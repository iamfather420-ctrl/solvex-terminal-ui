export type DaisyVocalFeatures = {
  jawOpen: number;
  lipWidth: number;
  vocalEnergy: number;
};

export const IDLE_VOCAL_FEATURES: DaisyVocalFeatures = {
  jawOpen: 0,
  lipWidth: 0.45,
  vocalEnergy: 0,
};

export function vocalFeaturesFromTimeDomain(samples: ArrayLike<number>): DaisyVocalFeatures {
  if (!samples.length) return IDLE_VOCAL_FEATURES;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centered = (Number(samples[i]) - 128) / 128;
    sumSquares += centered * centered;
  }
  const rms = Math.sqrt(sumSquares / samples.length);
  if (rms < 0.018) return IDLE_VOCAL_FEATURES;
  const jawOpen = Math.max(0, Math.min(1, rms * 3.4));
  return {
    jawOpen,
    lipWidth: Math.max(0.32, Math.min(0.72, 0.4 + rms * 0.9)),
    vocalEnergy: jawOpen,
  };
}

export function attachAudioAnalyser(audio: HTMLAudioElement): {
  sample: () => DaisyVocalFeatures;
  resume: () => Promise<void>;
  disconnect: () => void;
} | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return null;
  try {
    const context = new AudioContextCtor();
    const source = context.createMediaElementSource(audio);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.35;
    source.connect(analyser);
    analyser.connect(context.destination);
    const samples = new Uint8Array(analyser.fftSize);
    return {
      sample: () => {
        if (audio.paused || audio.ended) return IDLE_VOCAL_FEATURES;
        analyser.getByteTimeDomainData(samples);
        return vocalFeaturesFromTimeDomain(samples);
      },
      resume: async () => {
        if (context.state === "suspended") await context.resume();
      },
      disconnect: () => {
        try {
          source.disconnect();
          analyser.disconnect();
        } catch {
          // ignore
        }
        void context.close();
      },
    };
  } catch {
    return null;
  }
}
