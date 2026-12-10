/** Public Agora app identifier and encoder parameters used by the CC client. */
export const AgoraConfig = {
  appId: 'da91afd18fa84618bee90c5468b06a5f',
  encoder: { width: 240, height: 240, frameRate: 15, bitrateMax: 300 },
  // Conversation audio: 32 kHz mono / 24 Kbps rather than the SDK's music profile.
  audioEncoder: 'speech_standard',
} as const;
