type SpectralParameter = {
  u: number
  v: number
}

const SPECTRAL_BETA = 0.18
const SPECTRAL_MODES = [2, 3, 5, 7, 11, 13] as const
const SPECTRAL_LAMBDAS = SPECTRAL_MODES.map((mode) => SPECTRAL_BETA * Math.pow(mode, 1.5))
export const SPECTRAL_PLAYBACK_RATE = 0.3

const BASE_AMPLITUDES = [0.31, 0.24, 0.18, 0.13, 0.09, 0.06] as const
const BASE_PHASES = [0.31, 2.17, 4.02, 5.41, 1.24, 3.52] as const
const AMPLITUDE_MODULATION = [0.08, 0.11, 0.15, 0.19, 0.23, 0.27] as const
const PHASE_MODULATION = [0.16, 0.22, 0.34, 0.48, 0.62, 0.78] as const
const AMPLITUDE_X = [1, 1, 2, 2, 3, 4] as const
const AMPLITUDE_Y = [1, -1, 1, -2, 2, -3] as const
const PHASE_X = [1, 1, 2, 3, 3, 4] as const
const PHASE_Y = [-1, 1, -2, 1, -3, 2] as const
const AMPLITUDE_OFFSETS = [0.4, 1.7, 2.8, 4.2, 5.1, 0.9] as const
const PHASE_OFFSETS = [2.1, 0.8, 4.7, 1.9, 3.4, 5.6] as const
const TAU = Math.PI * 2

// The generalized golden ratio gives the deterministic two-dimensional R2 sequence.
const R2_G = 1.324717957244746
const R2_A1 = 1 / R2_G
const R2_A2 = 1 / (R2_G * R2_G)

function fract(value: number) {
  return value - Math.floor(value)
}

export function spectralParameterAt(index: number): SpectralParameter {
  const sample = index + 1
  return {
    u: fract(0.5 + R2_A1 * sample),
    v: fract(0.5 + R2_A2 * sample),
  }
}

export function sampleSpectralFamily(
  parameter: SpectralParameter,
  time: number,
  modeCount: number = SPECTRAL_MODES.length,
) {
  let x = 0
  let y = 0
  let dx = 0,
    dy = 0,
    ddx = 0,
    ddy = 0
  const activeModes = Math.min(modeCount, SPECTRAL_MODES.length)

  for (let mode = 0; mode < activeModes; mode++) {
    const amplitudeWave =
      TAU * (AMPLITUDE_X[mode] * parameter.u + AMPLITUDE_Y[mode] * parameter.v) +
      AMPLITUDE_OFFSETS[mode]
    const phaseWave =
      TAU * (PHASE_X[mode] * parameter.u + PHASE_Y[mode] * parameter.v) + PHASE_OFFSETS[mode]
    const amplitude =
      BASE_AMPLITUDES[mode] * (1 + AMPLITUDE_MODULATION[mode] * Math.sin(amplitudeWave))
    const phase = BASE_PHASES[mode] + PHASE_MODULATION[mode] * Math.sin(phaseWave)
    const rate = SPECTRAL_LAMBDAS[mode]
    const theta = rate * time + phase
    const real = amplitude * Math.cos(theta),
      imaginary = amplitude * Math.sin(theta)
    x += real
    y += imaginary
    // Differentiate each complex mode with respect to spectral time.
    dx -= rate * imaginary
    dy += rate * real
    ddx -= rate * rate * real
    ddy -= rate * rate * imaginary
  }

  return { x, y, dx, dy, ddx, ddy }
}

// The lake material uses the full spectrum. The project illustration samples two modes.
const FIELD_KX = [1, 2, 3, 1, 4, 2] as const
const FIELD_KY = [2, -1, 1, -3, 2, 5] as const
const FIELD_AMPLITUDES = [1, 0.72, 0.5, 0.38, 0.26, 0.18] as const
const FIELD_PHASES = [0.31, 2.17, 4.02, 5.41, 1.24, 3.52] as const

export const SPECTRAL_DIRECTION_GLSL = `
vec2 spectralWaterDirection(vec2 p, float time) {
  const float aspect = 1672.0 / 877.0;
  vec2 n = p * 2.0 - 1.0;
  vec2 velocity = vec2(0.0);
  ${FIELD_KX.map(
    (kx, index) => `{
    float term = ${FIELD_AMPLITUDES[index].toFixed(12)} * cos(
      ${kx.toFixed(12)} * n.x * aspect + ${FIELD_KY[index].toFixed(12)} * n.y +
      ${SPECTRAL_LAMBDAS[index].toFixed(12)} * time + ${FIELD_PHASES[index].toFixed(12)});
    velocity += vec2(${FIELD_KY[index].toFixed(12)}, ${(-kx).toFixed(12)}) * term;
  }`,
  ).join("\n")}
  velocity.x /= max(aspect, 0.65);
  float magnitude = length(velocity);
  return magnitude < 0.000001 ? vec2(0.0) : velocity / magnitude;
}
`
