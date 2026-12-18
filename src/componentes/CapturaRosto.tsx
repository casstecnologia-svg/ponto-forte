// Captura do rosto com prova de vida.
// 1) posicionar o rosto; 2) desafio em ordem sorteada: virar para os dois lados e piscar;
// 3) coletar leituras de frente e tirar a média. Uma foto parada não vira nem pisca.
// Nada de imagem sai do aparelho: só o vetor numérico e as notas.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Eye, Loader2, ScanFace, UserRound } from 'lucide-react'
import { abrirCamera, fecharCamera, ler, media, similaridade, type Leitura } from '../lib/rosto'

export interface ResultadoRosto {
  vetor: number[]
  antispoof: number
  vivacidade: number
  qualidade: number
  desafio: true
}

type Fase = 'carregando' | 'posicionar' | 'virar' | 'piscar' | 'coletar' | 'pronto'

const GIRO = 0.35 // ~20 graus para cada lado
const TEMPO_MAXIMO = 30000

const textos: Record<Fase, string> = {
  carregando: 'Preparando a câmera…',
  posicionar: 'Olhe para a câmera',
  virar: 'Vire o rosto devagar para um lado e para o outro',
  piscar: 'Agora feche e abra os olhos, devagar',
  coletar: 'Fique parado, olhando para a câmera',
  pronto: 'Pronto!',
}

function falar(t: string) {
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(t); u.lang = 'pt-BR'; u.rate = 0.95
  speechSynthesis.cancel(); speechSynthesis.speak(u)
}

export default function CapturaRosto({ leituras = 3, aoConcluir, aoFalhar, voz = true }: {
  leituras?: number
  aoConcluir: (r: ResultadoRosto) => void
  aoFalhar: (motivo: string) => void
  voz?: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [fase, setFase] = useState<Fase>('carregando')
  const [dica, setDica] = useState('')
  const [progresso, setProgresso] = useState(0)
  const concluir = useRef(aoConcluir); concluir.current = aoConcluir
  const falhar = useRef(aoFalhar); falhar.current = aoFalhar

  useEffect(() => {
    let ativo = true
    let stream: MediaStream | null = null
    const ordem: Fase[] = Math.random() < 0.5 ? ['virar', 'piscar'] : ['piscar', 'virar']
    const etapas: Fase[] = ['posicionar', ...ordem, 'coletar']
    let i = 0
    let referencia: number[] | null = null
    let olhoBase = 0
    const olhos: number[] = []
    let girouEsq = false, girouDir = false, fechou = false
    const coletados: number[][] = []
    const notas: { a: number; v: number; q: number }[] = []

    const mudar = (f: Fase) => {
      setFase(f)
      setProgresso(0)
      if (voz) falar(textos[f])
    }
    const avancar = () => { i += 1; mudar(etapas[i]) }
    const deFrente = (l: Leitura) => Math.abs(l.guinada) < 0.2 && l.centralizado && l.tamanho >= 0.2 && l.confianca > 0.5

    async function laco() {
      const inicio = Date.now()
      while (ativo) {
        if (Date.now() - inicio > TEMPO_MAXIMO) return falhar.current('Não foi possível confirmar. Tente de novo ou use a senha.')
        const v = video.current
        if (!v || v.readyState < 2) { await new Promise((r) => setTimeout(r, 100)); continue }
        const l = await ler(v)
        if (!ativo) return
        if (l.rostos === 0) { setDica('Não estou vendo seu rosto'); continue }
        if (l.rostos > 1) { setDica('Fique só você na frente da câmera'); continue }
        if (l.tamanho < 0.2) { setDica('Chegue mais perto'); continue }
        setDica('')
        const etapa = etapas[i]

        // o rosto não pode trocar no meio do processo
        if (referencia && deFrente(l) && l.vetor && similaridade(referencia, l.vetor) < 0.55) {
          return falhar.current('O rosto mudou durante a leitura. Tente de novo.')
        }

        if (etapa === 'posicionar') {
          if (!deFrente(l) || !l.vetor) { setDica(l.centralizado ? 'Olhe de frente para a câmera' : 'Centralize o rosto no círculo'); continue }
          olhos.push(l.abertura)
          setProgresso(olhos.length / 4)
          if (olhos.length >= 4) {
            referencia = l.vetor
            olhoBase = olhos.reduce((s, x) => s + x, 0) / olhos.length
            avancar()
          }
        } else if (etapa === 'virar') {
          if (l.guinada > GIRO) girouEsq = true
          if (l.guinada < -GIRO) girouDir = true
          setProgresso((Number(girouEsq) + Number(girouDir)) / 2)
          if (girouEsq && girouDir && Math.abs(l.guinada) < 0.2) avancar()
        } else if (etapa === 'piscar') {
          if (olhoBase > 0 && l.abertura < olhoBase * 0.65) { fechou = true; setProgresso(0.5) }
          if (fechou && l.abertura > olhoBase * 0.85) { setProgresso(1); avancar() }
        } else if (etapa === 'coletar') {
          if (!deFrente(l) || !l.vetor) { setDica('Olhe de frente para a câmera'); continue }
          coletados.push(l.vetor)
          notas.push({ a: l.antispoof, v: l.vivacidade, q: l.confianca })
          setProgresso(coletados.length / leituras)
          if (coletados.length >= leituras) {
            const m = (k: 'a' | 'v' | 'q') => notas.reduce((s, n) => s + n[k], 0) / notas.length
            setFase('pronto')
            fecharCamera(stream); stream = null
            return concluir.current({ vetor: media(coletados), antispoof: m('a'), vivacidade: m('v'), qualidade: m('q'), desafio: true })
          }
        }
      }
    }

    ;(async () => {
      try {
        if (!video.current) return
        stream = await abrirCamera(video.current)
        await ler(video.current) // carrega os modelos
        if (!ativo) return
        mudar('posicionar')
        await laco()
      } catch (e) {
        if (ativo) falhar.current(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message)
          ? 'A câmera não foi liberada. Permita o uso da câmera ou use a senha.'
          : 'Não foi possível usar a câmera deste aparelho. Use a senha.')
      }
    })()
    return () => { ativo = false; fecharCamera(stream) }
  }, [leituras, voz])

  const Icone = fase === 'virar' ? ArrowLeftRight : fase === 'piscar' ? Eye : fase === 'carregando' ? Loader2 : fase === 'coletar' ? ScanFace : UserRound
  return (
    <div className="space-y-4 text-center">
      <div className="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-full bg-slate-900 ring-8 ring-marca-500/40">
        <video ref={video} className="size-full -scale-x-100 object-cover" muted playsInline />
        <svg className="pointer-events-none absolute inset-0 size-full -rotate-90" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="48" fill="none" stroke="white" strokeOpacity="0.25" strokeWidth="3" />
          <circle cx="50" cy="50" r="48" fill="none" stroke="#22c55e" strokeWidth="3" strokeLinecap="round"
            strokeDasharray={`${Math.min(1, progresso) * 301.6} 301.6`} className="transition-all duration-300" />
        </svg>
        {fase === 'carregando' && <div className="absolute inset-0 flex items-center justify-center bg-slate-900/70"><Loader2 className="size-14 animate-spin text-white" /></div>}
      </div>
      <p className="flex items-center justify-center gap-2 text-2xl font-bold" aria-live="polite">
        <Icone className={`size-8 shrink-0 text-marca-600 ${fase === 'carregando' ? 'animate-spin' : ''}`} /> {textos[fase]}
      </p>
      <p className="h-6 text-lg font-semibold text-amber-600">{dica}</p>
    </div>
  )
}
