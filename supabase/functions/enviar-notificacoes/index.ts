// Ponto Forte — processa a fila de avisos externos (push no celular e WhatsApp oficial).
// Chamada a cada minuto pelo agendador do banco (pg_cron + pg_net) com a chave de serviço.
// Falha no envio nunca afeta o registro de ponto: a mensagem volta para a fila (até 5 tentativas).
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const URL = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const APP_URL = Deno.env.get('APP_URL') ?? 'https://ponto-forte.netlify.app'
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY')
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY')
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contato@pontoforte.app'
const WA_TOKEN = Deno.env.get('WHATSAPP_TOKEN')
const WA_PHONE_ID = Deno.env.get('WHATSAPP_PHONE_ID')
const WA_LANG = Deno.env.get('WHATSAPP_LANG') ?? 'pt_BR'

const pushAtivo = Boolean(VAPID_PUBLIC && VAPID_PRIVATE)
if (pushAtivo) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC!, VAPID_PRIVATE!)

interface Item { id: number; user_id: string; canal: string; modelo: string; parametros: Record<string, string>; tentativas: number }
type Resultado = { status: 'enviada' | 'falhou' | 'desativada'; erro?: string }

/** Monta a mensagem de modelo aprovado da WhatsApp Business Platform (sem dados pessoais). */
export function mensagemWhatsapp(telefone: string, modelo: string, link: string) {
  return {
    messaging_product: 'whatsapp', to: telefone, type: 'template',
    template: {
      name: modelo, language: { code: WA_LANG },
      // botão de URL do modelo: https://<app>/{{1}} → o link leva ao sistema autenticado
      components: [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: link.replace(/^\//, '') }] }],
    },
  }
}

const soDigitos = (s: string) => s.replace(/\D/g, '')

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? ''
  if (auth !== `Bearer ${SERVICE}`) return new Response('não autorizado', { status: 401 })
  const db = createClient(URL, SERVICE, { auth: { persistSession: false } })

  const { data: lote, error } = await db.rpc('reservar_fila', { p_limite: 50 })
  if (error) return new Response(JSON.stringify({ erro: error.message }), { status: 500 })
  const contagem = { enviada: 0, falhou: 0, desativada: 0 }

  for (const item of (lote ?? []) as Item[]) {
    let r: Resultado
    try {
      if (item.canal === 'push') r = await enviarPush(db, item)
      else if (item.canal === 'whatsapp') r = await enviarWhatsapp(db, item)
      else r = { status: 'desativada', erro: 'canal sem integração' }
    } catch (e) {
      r = { status: 'falhou', erro: e instanceof Error ? e.message.slice(0, 300) : 'erro' }
    }
    contagem[r.status]++
    await db.from('fila_mensagens').update({
      status: r.status, ultimo_erro: r.erro ?? null, enviado_em: r.status === 'enviada' ? new Date().toISOString() : null,
    }).eq('id', item.id)
  }
  return new Response(JSON.stringify({ processados: lote?.length ?? 0, ...contagem }), { headers: { 'Content-Type': 'application/json' } })
})

async function enviarPush(db: ReturnType<typeof createClient>, item: Item): Promise<Resultado> {
  if (!pushAtivo) return { status: 'desativada', erro: 'VAPID não configurado' }
  const { data: inscricoes } = await db.from('push_inscricoes').select('id, endpoint, p256dh, auth').eq('user_id', item.user_id)
  if (!inscricoes?.length) return { status: 'desativada', erro: 'usuário sem celular inscrito' }
  const carga = JSON.stringify({ titulo: item.parametros.titulo ?? 'Ponto Forte', link: item.parametros.link ?? '/' })
  let algum = false, ultimoErro = ''
  for (const i of inscricoes) {
    try {
      await webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } }, carga, { TTL: 3600 })
      algum = true
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await db.from('push_inscricoes').delete().eq('id', i.id) // inscrição expirada
      ultimoErro = `push ${status ?? ''} ${(e as Error).message}`.slice(0, 300)
    }
  }
  return algum ? { status: 'enviada' } : { status: 'falhou', erro: ultimoErro }
}

async function enviarWhatsapp(db: ReturnType<typeof createClient>, item: Item): Promise<Resultado> {
  if (!WA_TOKEN || !WA_PHONE_ID) return { status: 'desativada', erro: 'WhatsApp oficial não configurado' }
  const { data: s } = await db.from('servidores').select('telefone').eq('user_id', item.user_id).not('telefone', 'is', null).limit(1).maybeSingle()
  const tel = soDigitos(s?.telefone ?? '')
  if (tel.length < 10) return { status: 'desativada', erro: 'sem celular cadastrado' }
  const destino = tel.startsWith('55') ? tel : `55${tel}`
  const resp = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${WA_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(mensagemWhatsapp(destino, item.modelo, item.parametros.link ?? '/')),
  })
  if (resp.ok) return { status: 'enviada' }
  return { status: 'falhou', erro: `whatsapp ${resp.status} ${(await resp.text()).slice(0, 250)}` }
}

export { APP_URL }
