use omni_stream::{error, storage};
mod lance_preview;

fn main() -> anyhow::Result<()> {
  lance_preview::worker::run()
}
