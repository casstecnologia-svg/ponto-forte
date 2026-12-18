# Biometria no Ponto Forte — plano

Situação: **não implementada**. Este documento descreve como será feita. Nada de simulador é apresentado como biometria funcional.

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

## Facial com prova de vida

Câmera do tablet/celular, verificação **1:1** (é você mesmo?), com **prova de vida** para não aceitar foto ou vídeo. Prova de vida confiável exige fornecedor especializado; será avaliado com testes reais antes de ligar.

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
