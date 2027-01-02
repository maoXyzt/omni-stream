use super::{AppError, DISPLAY_BYTES, PageBuffer, budget};
use arrow_array::{Array, BinaryArray, LargeBinaryArray, RecordBatch};
use image::{
  DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, Limits,
  codecs::{
    jpeg::JpegDecoder,
    png::{PngDecoder, PngEncoder},
    webp::WebPDecoder,
  },
};
use std::io::Cursor;

fn invalid() -> AppError {
  AppError::Unsupported("expected an inline JPEG, PNG or WebP image".into())
}

pub(super) fn render(batch: RecordBatch, thumbnail: bool) -> Result<Vec<u8>, AppError> {
  if batch.num_columns() != 1 || batch.num_rows() != 1 || batch.column(0).is_null(0) {
    return Err(invalid());
  }
  let value = batch.column(0).as_any();
  let bytes = if let Some(a) = value.downcast_ref::<BinaryArray>() {
    a.value(0)
  } else if let Some(a) = value.downcast_ref::<LargeBinaryArray>() {
    a.value(0)
  } else {
    return Err(invalid());
  };
  if bytes.len() > DISPLAY_BYTES {
    return Err(AppError::LancePageTooLarge(super::DISPLAY_LIMIT));
  }
  let format = image::guess_format(bytes).map_err(|_| invalid())?;
  budget::begin_image_decode();
  let reader = Cursor::new(bytes);
  let mut limits = Limits::default();
  limits.max_alloc = Some(64 << 20);
  limits.max_image_width = Some(8192);
  limits.max_image_height = Some(8192);
  // A single decoded frame cannot bound the work a browser would do
  // when playing an animated original. Accept only static images.
  let mut decoder: Box<dyn ImageDecoder + '_> = match format {
    ImageFormat::Jpeg => Box::new(JpegDecoder::new(reader).map_err(|_| invalid())?),
    ImageFormat::Png => {
      let png = PngDecoder::with_limits(reader, limits.clone()).map_err(|_| invalid())?;
      if png.is_apng().map_err(|_| invalid())? {
        return Err(invalid());
      }
      Box::new(png)
    }
    ImageFormat::WebP => {
      let webp = WebPDecoder::new(reader).map_err(|_| invalid())?;
      if webp.has_animation() {
        return Err(invalid());
      }
      Box::new(webp)
    }
    _ => return Err(invalid()),
  };
  decoder.set_limits(limits).map_err(|_| invalid())?;
  let (w, h) = decoder.dimensions();
  if w == 0
    || h == 0
    || u64::from(w) * u64::from(h) > 12_000_000
    || decoder.total_bytes() > 48_000_000
  {
    return Err(AppError::LancePageTooLarge(
      "image exceeds preview dimensions",
    ));
  }
  let orientation = decoder.orientation().map_err(|_| invalid())?;
  let mut decoded = DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
  if !thumbnail {
    return Ok(bytes.to_vec());
  }
  decoded.apply_orientation(orientation);
  let small = if w.max(h) > 512 {
    decoded.thumbnail(512, 512)
  } else {
    decoded
  }
  .into_rgba8();
  let mut out = PageBuffer::default();
  PngEncoder::new(&mut out)
    .write_image(
      &small,
      small.width(),
      small.height(),
      image::ExtendedColorType::Rgba8,
    )
    .map_err(|_| invalid())?;
  Ok(out.0)
}

#[cfg(test)]
mod tests {
  use super::*;
  use arrow_array::ArrayRef;
  use std::sync::Arc;

  fn batch(bytes: Option<&[u8]>, large: bool) -> RecordBatch {
    let a: ArrayRef = if large {
      Arc::new(LargeBinaryArray::from(vec![bytes]))
    } else {
      Arc::new(BinaryArray::from(vec![bytes]))
    };
    RecordBatch::try_from_iter([("img", a)]).unwrap()
  }

  #[test]
  fn validates_and_resizes_inline_images() {
    let mut bytes = Cursor::new(Vec::new());
    DynamicImage::new_rgb8(1024, 256)
      .write_to(&mut bytes, ImageFormat::Png)
      .unwrap();
    for large in [false, true] {
      let data = batch(Some(bytes.get_ref()), large);
      assert_eq!(&render(data.clone(), false).unwrap(), bytes.get_ref());
      let small = image::load_from_memory(&render(data, true).unwrap()).unwrap();
      assert_eq!((small.width(), small.height()), (512, 128));
      for invalid in [
        None,
        Some(b"<svg/>".as_slice()),
        Some(&bytes.get_ref()[..20]),
      ] {
        assert!(render(batch(invalid, large), false).is_err());
      }
    }
  }

  #[test]
  fn rejects_large_dimensions_and_payloads() {
    let mut bytes = Cursor::new(Vec::new());
    DynamicImage::new_rgb8(8193, 1)
      .write_to(&mut bytes, ImageFormat::Png)
      .unwrap();
    assert!(render(batch(Some(bytes.get_ref()), false), true).is_err());
    assert!(matches!(
      render(batch(Some(&vec![0; DISPLAY_BYTES + 1]), true), false),
      Err(AppError::LancePageTooLarge(_))
    ));
  }
}
