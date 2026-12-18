// Copia para public/modelos apenas os modelos de rosto usados (detecção, malha, íris,
// descrição, anti-foto e vivacidade). Roda antes do dev e do build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const origem = join('node_modules', '@vladmandic', 'human', 'models')
const destino = join('public', 'modelos')
mkdirSync(destino, { recursive: true })
for (const m of ['blazeface', 'facemesh', 'iris', 'faceres', 'antispoof', 'liveness']) {
  for (const ext of ['json', 'bin']) {
    const arq = `${m}.${ext}`
    if (!existsSync(join(origem, arq))) throw new Error(`Modelo ausente: ${arq}`)
    copyFileSync(join(origem, arq), join(destino, arq))
  }
}
console.log('modelos de rosto copiados para public/modelos')
