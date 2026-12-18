# Biometria no Ponto Forte — plano

Situação: **facial implementada nos totens** (desligada por padrão); **digital ainda não implementada**.

## Digital — leitor Futronic FS80H (Jandaia)

O navegador não acessa leitor USB diretamente. A integração terá três partes:

1. **Agente local "Ponto Forte Leitor"** (Windows; depois Android via USB OTG), instalado no computador do totem.
   - Captura a imagem pelo `ftrScanAPI` (vem com o driver Futronic) ou pelo SDK Futronic.
   - Extrai o template no padrão **ISO/IEC 19794-2** com **SourceAFIS** (código aberto, Apache 2.0) ou SDK comercial (Griaule, Neurotechnology), conforme a avaliação de precisão.
   - Expõe `https://127.0.0.1:<porta>` só para a página `/totem` autorizada.
2. **Cadastro (enrollment)**: o RH registra 2 dedos por servidor (ex.: polegar e indicador direitos), 3 leituras cada. Guardamos **somente o template**, nunca a imagem, criptografado e numa tabela separada (`biometria_templates`), acessível apenas pelas funções do servidor.
3. **Verificação 1:1** no totem: CPF → dedo no leitor → comparação com os templates daquele CPF → registro com `metodo = 'digital'` e a pontuação de semelhança gravada para auditoria.
   - A digital **substitui o PIN**, não bloqueia: se o leitor falhar ou o dedo não for lido, o servidor usa o PIN (alternativa acessível, exigida também para quem não tem digital legível).

Ponto a decidir: comparação no agente (mais simples, confia no aparelho autorizado) ou no servidor (template nunca sai do banco; exige serviço de comparação fora do Supabase Edge, que não roda Java/.NET).

## Facial com prova de vida (implementada)

- Motor: Human (TensorFlow.js) rodando **no próprio aparelho**; modelos servidos pelo app (`public/modelos`, copiados no build). Funciona em webcam comum, tablet e celular, no navegador.
- O aparelho calcula um **vetor de 1024 números** (não é foto e não volta a ser foto). Nenhuma imagem sai do aparelho.
- Cadastro pelo RH (`Servidores` → ícone de rosto), com o servidor presente: prova de vida + 6 leituras de frente, média. O vetor é gravado **criptografado** (`pgp_sym_encrypt`, chave no Vault) em `biometria_rostos`, sem acesso pela API.
- Verificação 1:1 no totem autorizado: CPF → "Olhar para a câmera" → prova de vida → comparação **no servidor** (`totem_registrar_rosto`) com limiar da prefeitura (0,72 normal / 0,80 rigoroso). Marcação gravada com `metodo = 'rosto'` e a semelhança.
- Prova de vida: desafio em ordem sorteada (virar o rosto para os dois lados e fechar/abrir os olhos), o rosto não pode trocar no meio, uma só pessoa na imagem, notas mínimas dos modelos anti-foto e vivacidade, limite de 30 s. Foto parada não passa (testado).
- Limites honestos: não é PAD certificado (ISO/IEC 30107-3); um vídeo bem feito da pessoa ou máscara 3D podem enganar. Por isso o rosto só vale em **totem autorizado** (presencial) e a senha sempre funciona. 5 falhas bloqueiam o CPF naquele aparelho por 15 min.
- **Sem CPF (identificação 1:N)**: no totem, "Bater ponto com o rosto" procura a pessoa entre os rostos cadastrados da prefeitura (`totem_identificar_rosto`). Exige semelhança maior (limiar + 0,06, mínimo 0,78) e diferença de pelo menos 0,06 para a segunda pessoa mais parecida; na dúvida não escolhe ninguém e pede o CPF. 10 falhas em 5 min no aparelho bloqueiam o modo sem CPF. Saudação falada: bom dia / boa tarde / boa noite + nome.
- Ligar/desligar: só o administrador municipal, em `Conformidade`, depois do RIPD. Fica na auditoria.

## LGPD (obrigatório antes de ativar com dados reais)

- Biometria é dado pessoal sensível (art. 5º, II e art. 11). A prefeitura define finalidade, base legal (cumprimento de obrigação legal/execução de políticas públicas; **não** depender só de consentimento na relação de trabalho) e encarregado.
- Relatório de Impacto (RIPD) antes de ativar.
- Retenção: templates apagados no desligamento, preservando os registros de ponto.
- Nada de uso para outra finalidade ou treino de modelos.

## Próximos passos

1. Saber se o totem será **computador Windows** ou **tablet Android**.
2. Comprar/emprestar um FS80H para desenvolvimento e teste.
3. Protótipo do agente com captura + SourceAFIS e medição de falsa aceitação/rejeição com voluntários.
4. Tabelas, telas de cadastro de digital e verificação no totem.
