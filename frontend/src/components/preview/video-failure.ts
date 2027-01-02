import { translate } from '@/i18n'
export interface VideoFailure {
  kind: 'unsupported' | 'load' | 'transcode'
  title: string
  description: string
}

export function describeTranscodeFailure(): VideoFailure {
  return {
    kind: 'transcode',
    title: translate("Compatible playback failed."),
    description:
      translate("The server could not convert this video. Try again or download the original."),
  }
}

export function describeVideoFailure(
  code?: number,
  compatiblePlaybackAvailable = true,
): VideoFailure {
  // HTML MediaError: 3 = decode failed, 4 = source/format unsupported.
  if (code === 3 || code === 4) {
    return {
      kind: 'unsupported',
      title: translate("This browser can't play this video."),
      description: compatiblePlaybackAvailable
        ? translate("The video may use a codec this browser doesn't support. Download it and open it in a local video player.")
        : translate("The video may use a codec this browser doesn't support. Server-side compatible playback is unavailable because FFmpeg is missing or transcoding is disabled. Download it and open it in a local video player."),
    }
  }
  return {
    kind: 'load',
    title: translate("Failed to load video."),
    description: translate("Check your connection and try again."),
  }
}
