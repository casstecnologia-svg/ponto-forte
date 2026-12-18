import { supabase } from './supabase'

const CHAVE_VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export function pushSuportado() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && Boolean(CHAVE_VAPID)
}

function base64ParaBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const bin = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export async function pushAtivo(): Promise<boolean> {
  if (!pushSuportado()) return false
  const reg = await navigator.serviceWorker.getRegistration('/sw.js')
  return Boolean(await reg?.pushManager.getSubscription())
}

/** Pede permissão, inscreve este aparelho e salva a inscrição no banco. */
export async function ativarPush(): Promise<void> {
  if (!pushSuportado()) throw new Error('Este aparelho ou navegador não aceita notificações. No iPhone, adicione o app à tela inicial primeiro.')
  const permissao = await Notification.requestPermission()
  if (permissao !== 'granted') throw new Error('Permissão de notificação negada. Libere nas configurações do navegador.')
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: base64ParaBytes(CHAVE_VAPID!),
  })
  const j = sub.toJSON()
  const { data: u } = await supabase.auth.getUser()
  const { error } = await supabase.from('push_inscricoes').upsert({
    user_id: u.user!.id, endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth, aparelho: navigator.userAgent.slice(0, 150),
  }, { onConflict: 'endpoint' })
  if (error) throw error
}

export async function desativarPush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js')
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await supabase.from('push_inscricoes').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  }
}
