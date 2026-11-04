// The service has no disk and no maintenance mode. A set key from a retired
// storage path (even an empty one) stops the container and the launcher instead
// of suggesting that data persists. Shared by container-entry.mjs (before root
// is dropped) and config.mjs; it imports nothing.
export const RETIRED_STORAGE_KEYS = Object.freeze(['CROUPIER_CLOUD_DATA_ROOT', 'CROUPIER_STORAGE_MAINTENANCE',
  'CROUPIER_DATA_DIR', 'LAB_STUDIO_DATA_DIR', 'CROUPIER_PRESENTATION_STUDIO_DIR', 'CROUPIER_GENERATIONS_DIR',
  'CROUPIER_GENERATED_SPEECH_DIR', 'LAB_VIDEO_ARCHIVE']);
