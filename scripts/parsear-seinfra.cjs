/**
 * Parser SEINFRA-CE (Tabela de Insumos XLS)
 * Converte o XLS oficial para JSON no padrão precos-obras-br
 *
 * Uso:
 *   node scripts/parsear-seinfra.cjs --arquivo "dados/seinfra/Tabela-de-Insumos-028---ENC.-SOCIAIS-114,15.xls"
 *   node scripts/parsear-seinfra.cjs --arquivo "dados/seinfra/Tabela-de-Insumos-028---ENC.-SOCIAIS-114,15.xls" --ref 2023-10
 */

const XLSX = require('xlsx')
const fs   = require('fs')
const path = require('path')

function log(msg) { console.log(`[${new Date().toISOString().slice(11,19)}] ${msg}`) }

function extrairDataDoNomeArquivo(nome) {
  // Tenta extrair ano/mes do nome ou do conteudo
  const match = nome.match(/(\d{4})[_-]?(\d{2})/)
  if (match) return `${match[1]}-${match[2]}`
  return null
}

function limparGrupo(grupoRaw) {
  // "COTAÇÃO / MAO DE OBRA (C/ ENCARGOS)" → "MAO DE OBRA"
  return grupoRaw.replace(/^COTAÇÃO\s*\/\s*/i, '').replace(/\s*\(.*?\)\s*/g, '').trim()
}

function main() {
  const args    = process.argv.slice(2)
  const idxArq  = args.indexOf('--arquivo')
  const idxRef  = args.indexOf('--ref')

  if (idxArq === -1) {
    console.log('Uso: node scripts/parsear-seinfra.cjs --arquivo "dados/seinfra/Tabela-XXX.xls"')
    console.log('     Opcional: --ref 2023-10  (se não conseguir detectar do arquivo)')
    process.exit(0)
  }

  const arquivoRel = args[idxArq + 1]
  const arquivo    = path.resolve(process.cwd(), arquivoRel)
  const refManual  = idxRef !== -1 ? args[idxRef + 1] : null

  if (!fs.existsSync(arquivo)) {
    console.error(`ERRO: Arquivo não encontrado: ${arquivo}`)
    process.exit(1)
  }

  console.log('════════════════════════════════════════════════════')
  console.log('  precos-obras-br — Parser SEINFRA-CE')
  console.log('════════════════════════════════════════════════════')
  log(`Lendo: ${path.basename(arquivo)}`)

  const wb    = XLSX.readFile(arquivo)
  const sheet = wb.Sheets[wb.SheetNames[0]]
  const rows  = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })

  log(`Total de linhas: ${rows.length}`)

  // Extrai data de referência do cabeçalho (linha 0)
  let dataRef = refManual
  if (!dataRef) {
    const header0 = String(rows[0]?.[3] || '')
    const match   = header0.match(/(\d{2})\/(\d{2})\/(\d{4})/)
    if (match) {
      dataRef = `${match[3]}-${match[2]}`
    } else {
      dataRef = extrairDataDoNomeArquivo(path.basename(arquivo)) || 'desconhecida'
    }
  }
  log(`Data de referência detectada: ${dataRef}`)

  // Extrai descrição da tabela (encargo social %)
  const tituloTabela = String(rows[0]?.[1] || '').replace(/\n/g, ' ').trim()
  log(`Tabela: ${tituloTabela}`)

  // Itera linhas a partir do cabeçalho (linha 5 = índice 5)
  const insumos = []
  let grupoAtual = ''
  let ignoradas  = 0

  for (let i = 5; i < rows.length; i++) {
    const [col0, col1, col2, col3] = rows[i]

    // Linha de grupo: col0 preenchida, col1 vazia
    if (col0 && !col1) {
      grupoAtual = limparGrupo(String(col0))
      continue
    }

    // Linha de insumo: col0 = código (começa com I ou número)
    const codigo = String(col0 || '').trim()
    const descricao = String(col1 || '').trim()
    const unidade   = String(col2 || '').trim().toUpperCase()
    const valor     = parseFloat(col3) || 0

    if (!codigo || !descricao) { ignoradas++; continue }

    insumos.push({
      codigo,
      descricao,
      unidade:  unidade || 'UN',
      grupo:    grupoAtual || null,
      preco:    valor,
    })
  }

  log(`Insumos extraídos: ${insumos.length} | Linhas ignoradas: ${ignoradas}`)

  // Monta saída no padrão precos-obras-br
  const saida = {
    base:            'SEINFRA',
    uf:              'CE',
    data_referencia: dataRef,
    titulo:          tituloTabela,
    total:           insumos.length,
    gerado_em:       new Date().toISOString(),
    insumos,
  }

  // Salva na pasta dados/seinfra/ce/
  const dir = path.join(process.cwd(), 'dados', 'seinfra', 'ce')
  fs.mkdirSync(dir, { recursive: true })

  const nomeVers   = `insumos-seinfra-ce-${dataRef}.json`
  const nomeLatest = `insumos-seinfra-ce-latest.json`

  fs.writeFileSync(path.join(dir, nomeVers),   JSON.stringify(saida, null, 2), 'utf8')
  fs.writeFileSync(path.join(dir, nomeLatest), JSON.stringify(saida, null, 2), 'utf8')

  log(`✓ Salvo: dados/seinfra/ce/${nomeVers}`)
  log(`✓ Salvo: dados/seinfra/ce/${nomeLatest}`)

  // Atualiza manifest
  const manifestPath = path.join(process.cwd(), 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const base = manifest.bases.find(b => b.codigo === 'SEINFRA')
  if (base) {
    if (!base.estados_disponiveis.includes('ce')) base.estados_disponiveis.push('ce')
    base.ativo = true
    base.ultima_referencia = dataRef
    manifest.atualizado_em = new Date().toISOString().slice(0, 10)
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
    log('✓ manifest.json atualizado')
  }

  console.log('════════════════════════════════════════════════════')
  log(`Concluído! ${insumos.length} insumos extraídos.`)
  log('Próximo passo: git add . && git commit -m "dados: SEINFRA-CE" && git push')
  console.log('════════════════════════════════════════════════════')
}

main()
