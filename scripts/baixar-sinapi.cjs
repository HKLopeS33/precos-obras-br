/**
 * Baixador SINAPI via API Orcamentador
 * Salva os dados como JSON em dados/sinapi/<uf>/
 *
 * Uso:
 *   node scripts/baixar-sinapi.cjs --uf pe
 *   node scripts/baixar-sinapi.cjs --uf all
 *
 * Requer .env com: ORCAMENTADOR_API_KEY=...
 */

const fetch = require('node-fetch')
const fs    = require('fs')
const path  = require('path')

require('dotenv').config()

const API_BASE = 'https://orcamentador.com.br/api'
const API_KEY  = process.env.ORCAMENTADOR_API_KEY
const LIMITE   = 100
const CONC     = 3

const UFS_DISPONIVEIS = ['pe','sp','rj','mg','ba','rs','pr','sc','go','df','ce','am','pa','mt','ms','go','al','ma','pi','rn','pb','se','to','ro','ac','ap','rr','es']

function log(msg) { console.log(`[${new Date().toISOString().slice(11,19)}] ${msg}`) }

async function apiGet(endpoint, params = {}) {
  const url = new URL(`${API_BASE}/${endpoint}/`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  const res = await fetch(url.toString(), {
    headers: { 'X-API-Key': API_KEY },
    timeout: 30_000,
  })
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`)
  return res.json()
}

async function baixarUF(uf) {
  log(`── Baixando SINAPI-${uf.toUpperCase()} ──`)

  const primeira = await apiGet('composicoes', { estado: uf, limit: LIMITE, page: 1 })
  const { total_paginas, total_resultados } = primeira
  const dataRef = primeira.dados?.[0]?.data_referencia?.slice(0, 7) ?? 'desconhecida'
  log(`  ${total_resultados} composições | ${total_paginas} pgs | ref: ${dataRef}`)

  const todas = [...(primeira.dados || [])]

  for (let p = 2; p <= total_paginas; p += CONC) {
    const lote = Array.from({ length: Math.min(CONC, total_paginas - p + 1) }, (_, i) => p + i)
    const resultados = await Promise.all(lote.map(pag =>
      apiGet('composicoes', { estado: uf, limit: LIMITE, page: pag })
        .catch(e => { log(`  ⚠️  pág ${pag}: ${e.message}`); return { dados: [] } })
    ))
    resultados.forEach(r => todas.push(...(r.dados || [])))
    const pct = Math.round((Math.min(p + CONC - 1, total_paginas) / total_paginas) * 100)
    process.stdout.write(`\r  ${pct}% — ${todas.length}/${total_resultados}   `)
  }
  console.log()

  const saida = {
    base:            'SINAPI',
    uf:              uf.toUpperCase(),
    data_referencia: dataRef,
    total:           todas.length,
    gerado_em:       new Date().toISOString(),
    composicoes: todas.map(c => ({
      codigo:              String(c.codigo),
      descricao:           c.descricao,
      unidade:             (c.unidade || 'UN').toUpperCase(),
      grupo:               c.grupo ?? null,
      classe:              c.classe ?? null,
      tipo:                c.tipo ?? null,
      preco_desonerado:    parseFloat(c.preco_desonerado)    || 0,
      preco_naodesonerado: parseFloat(c.preco_naodesonerado) || 0,
      preco_semencargos:   parseFloat(c.preco_semencargos)   || 0,
    })),
  }

  const dir = path.join(__dirname, '..', 'dados', 'sinapi', uf)
  fs.mkdirSync(dir, { recursive: true })

  fs.writeFileSync(
    path.join(dir, `composicoes-sinapi-${uf}-${dataRef}.json`),
    JSON.stringify(saida, null, 2), 'utf8'
  )
  fs.writeFileSync(
    path.join(dir, `composicoes-sinapi-${uf}-latest.json`),
    JSON.stringify(saida, null, 2), 'utf8'
  )

  // Atualiza manifest.json com o estado disponível
  atualizarManifest('SINAPI', uf, dataRef)

  log(`  ✓ Salvo em dados/sinapi/${uf}/`)
  return saida.total
}

function atualizarManifest(codigoBase, uf, dataRef) {
  const manifestPath = path.join(__dirname, '..', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const base = manifest.bases.find(b => b.codigo === codigoBase)
  if (!base) return
  if (!base.estados_disponiveis.includes(uf)) base.estados_disponiveis.push(uf)
  base.estados_disponiveis.sort()
  base.ativo = true
  if (dataRef !== 'desconhecida') base.ultima_referencia = dataRef
  manifest.atualizado_em = new Date().toISOString().slice(0, 10)
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
}

async function main() {
  if (!API_KEY) {
    console.error('ERRO: ORCAMENTADOR_API_KEY não definida no .env')
    console.error('Solicite em: contato@orcamentador.com.br')
    process.exit(1)
  }

  const args  = process.argv.slice(2)
  const ufArg = args[args.indexOf('--uf') + 1]?.toLowerCase()

  if (!ufArg) {
    console.log('Uso: node scripts/baixar-sinapi.cjs --uf pe')
    console.log('     node scripts/baixar-sinapi.cjs --uf all')
    process.exit(0)
  }

  const ufs = ufArg === 'all' ? ['pe','sp','rj','mg','ba','rs','pr','sc','go','df'] : [ufArg]

  console.log('═══════════════════════════════════════════════')
  console.log('  precos-obras-br — Downloader SINAPI')
  console.log('═══════════════════════════════════════════════')

  let totalGeral = 0
  for (const uf of ufs) {
    const total = await baixarUF(uf)
    totalGeral += total
    console.log()
  }

  console.log('═══════════════════════════════════════════════')
  log(`Concluído. Total: ${totalGeral} composições`)
  log('Faça commit + push para disponibilizar no GitHub.')
  console.log('═══════════════════════════════════════════════')
}

main().catch(e => {
  console.error('\n❌ ERRO:', e.message)
  process.exit(1)
})
