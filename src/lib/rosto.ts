// Biometria facial no navegador (Human / TensorFlow.js, modelos servidos pelo próprio app).
// O aparelho só calcula um vetor numérico do rosto (não reversível em foto) e as notas de
// "anti-foto" e "vivacidade". Nenhuma imagem é enviada nem guardada.
// A comparação com o rosto cadastrado acontece no servidor, onde o vetor fica criptografado.
import type { Human, Config, FaceResult } from '@vladmandic/human'

export const VERSAO_MODELO = 'human-faceres-3.3'

let instancia: Promise<Human> | null = null

export function carregarMotor(): Promise<Human> {
  instancia ??= (async () => {
    const { Human } = await import('@vladmandic/human')
    const config: Partial<Config> = {
      modelBasePath: '/modelos/',
      backend: 'webgl',
      cacheSensitivity: 0,
      filter: { enabled: true, equalization: true },
      face: {
        enabled: true,
        detector: { enabled: true, rotation: true, maxDetected: 2, minConfidence: 0.5, return: false },
        mesh: { enabled: true },
        iris: { enabled: true },
        description: { enabled: true },
        antispoof: { enabled: true },
        liveness: { enabled: true },
        emotion: { enabled: false },
      } as Config['face'],
      body: { enabled: false } as Config['body'],
      hand: { enabled: false } as Config['hand'],
      object: { enabled: false } as Config['object'],
      gesture: { enabled: true },
      segmentation: { enabled: false } as Config['segmentation'],
    }
    const h = new Human(config)
    await h.load()
    await h.warmup()
    return h
  })()
  instancia.catch(() => { instancia = null })
  return instancia
}

export interface Leitura {
  rostos: number
  vetor: number[] | null
  antispoof: number
  vivacidade: number
  guinada: number // rotação esquerda/direita (radianos)
  tamanho: number // fração da largura da imagem ocupada pelo rosto
  centralizado: boolean
  confianca: number
  abertura: number // abertura média dos olhos (cai quando pisca)
}

type P = number[]
const d = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1])
/** Razão de abertura do olho (EAR) pelos pontos da malha facial. */
function aberturaOlhos(m: P[] | undefined): number {
  if (!m || m.length < 400) return 0
  const esq = (d(m[159], m[145]) + d(m[158], m[153])) / (2 * d(m[33], m[133]))
  const dir = (d(m[386], m[374]) + d(m[385], m[380])) / (2 * d(m[362], m[263]))
  return (esq + dir) / 2
}

export function normalizar(v: number[]): number[] {
  const n = Math.hypot(...v) || 1
  return v.map((x) => x / n)
}

export function similaridade(a: number[], b: number[]): number {
  const na = normalizar(a), nb = normalizar(b)
  return na.reduce((s, x, i) => s + x * nb[i], 0)
}

export function media(vetores: number[][]): number[] {
  const soma = vetores[0].map((_, i) => vetores.reduce((s, v) => s + v[i], 0) / vetores.length)
  return normalizar(soma)
}

export async function ler(fonte: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement): Promise<Leitura> {
  const h = await carregarMotor()
  const r = await h.detect(fonte)
  const largura = 'videoWidth' in fonte ? fonte.videoWidth : (fonte as HTMLImageElement).naturalWidth || fonte.width
  const altura = 'videoHeight' in fonte ? fonte.videoHeight : (fonte as HTMLImageElement).naturalHeight || fonte.height
  const f: FaceResult | undefined = [...r.face].sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0]
  if (!f) return { rostos: 0, vetor: null, antispoof: 0, vivacidade: 0, guinada: 0, tamanho: 0, centralizado: false, confianca: 0, abertura: 0 }
  const [x, y, w, hgt] = f.box
  const cx = (x + w / 2) / largura, cy = (y + hgt / 2) / altura
  return {
    rostos: r.face.length,
    vetor: f.embedding?.length ? Array.from(f.embedding) : null,
    antispoof: f.real ?? 0,
    vivacidade: f.live ?? 0,
    guinada: f.rotation?.angle?.yaw ?? 0,
    tamanho: w / largura,
    centralizado: Math.abs(cx - 0.5) < 0.2 && Math.abs(cy - 0.5) < 0.25,
    confianca: f.faceScore ?? f.score ?? 0,
    abertura: aberturaOlhos(f.mesh as P[]),
  }
}

export async function abrirCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este aparelho não permite usar a câmera pelo navegador.')
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
  video.srcObject = stream
  video.muted = true
  video.playsInline = true
  await video.play()
  return stream
}

export function fecharCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}
