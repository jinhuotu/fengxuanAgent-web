export const VIDEO_FILE_EXTENSIONS = ['.mp4', '.webm'] as const
export const IMAGE_FILE_EXTENSIONS = ['.png', '.jpg', '.jpeg'] as const
// 浏览器上传超时必须 ≥ 后端接收 + 排队 + 解析之和，改后端要同步改这里。
export const VIDEO_RECEIVE_MINUTES = 5
export const VIDEO_QUEUE_MINUTES = 10
export const VIDEO_PARSE_MINUTES = 15

// 做什么：让上传校验和请求超时使用同一组视频后缀
// 入参：含后缀的文件名
// 返回：MP4 或 WebM 时为 true，忽略大小写
export function isVideoFilename(filename: string): boolean {
  const lowercaseName = filename.toLowerCase()
  return VIDEO_FILE_EXTENSIONS.some((extension) => lowercaseName.endsWith(extension))
}

// 做什么：识别使用独立 OCR 等待时间的文件后缀
// 入参：含后缀的文件名
// 返回：PNG 或 JPEG 时为 true，忽略大小写
export function isImageFilename(filename: string): boolean {
  const lowercaseName = filename.toLowerCase()
  return IMAGE_FILE_EXTENSIONS.some((extension) => lowercaseName.endsWith(extension))
}
