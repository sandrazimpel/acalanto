# 🌙 Acalanto — Avaliação de Dor Neonatal

Aplicativo web para avaliação sistemática da dor em recém-nascidos internados em UTI neonatal, usando a escala **NIPS** (Neonatal Infant Pain Scale).

100% front-end — sem backend, sem contas, sem servidor. Todos os dados ficam salvos apenas no navegador do dispositivo (`localStorage`).

**[➡️ Ver demo ao vivo](#)** _(atualize este link depois do deploy no Vercel)_

---

## ✨ Funcionalidades

- Cadastro de recém-nascidos (nome, prontuário, nascimento, admissão, peso, leito, **idade gestacional**)
- Avaliação de dor pela escala **NIPS** (6 parâmetros, escore 0–7), passo a passo
- Registro de **procedimento realizado no momento da avaliação** (dolorosos, não dolorosos ou personalizado)
- Registro de condutas/intervenções (farmacológicas e não farmacológicas)
- Painel com alertas de dor intensa, gráfico de evolução (7/14/30 dias) e linha do tempo
- Exportação em **CSV** e relatório para impressão/**PDF**
- Modo escuro (plantão noturno)
- Recuperação automática de backup em caso de dados corrompidos
- Instalável como **PWA** (ícone na tela inicial, funciona offline)

## ⚠️ Aviso importante

Este é um projeto de referência/estudo. **Não é um dispositivo médico certificado.** Todas as decisões clínicas devem ser validadas por profissionais de saúde qualificados, seguindo os protocolos da instituição. Os dados ficam armazenados apenas localmente no navegador — não há sincronização entre dispositivos nem backup em nuvem; limpar os dados do navegador apaga os registros permanentemente (exceto pelo backup automático de 1 nível mantido no próprio `localStorage`).

## 🗂️ Estrutura do projeto

```
acalanto/
├── index.html              # Ponto de entrada
├── manifest.json            # Manifesto PWA
├── favicon.svg               # Ícone
├── vercel.json                # Config de deploy (headers de cache)
├── assets/
│   ├── css/
│   │   └── acalanto.css      # Design system + estilos da aplicação
│   ├── js/
│   │   └── acalanto.js       # Lógica da aplicação (estado, views, storage)
│   └── fonts/
│       ├── Inter-Regular.woff2
│       ├── Poppins-SemiBold.woff2
│       └── Poppins-Bold.woff2
├── LICENSE
└── README.md
```

Sem build step, sem `package.json`, sem dependências — apenas HTML, CSS e JavaScript puro (vanilla).

## 🚀 Rodando localmente

Como é um site 100% estático, basta servir a pasta com qualquer servidor HTTP simples (abrir `index.html` direto do disco com `file://` funciona na maioria dos navegadores, mas um servidor local evita eventuais bloqueios de CORS em fontes/manifest):

```bash
# Opção 1 — Python (já vem instalado na maioria dos sistemas)
python3 -m http.server 8000

# Opção 2 — Node (via npx, sem instalar nada globalmente)
npx serve .

# Opção 3 — VS Code
# Extensão "Live Server" → botão direito em index.html → "Open with Live Server"
```

Depois acesse `http://localhost:8000`.

## 📦 Publicando no GitHub

```bash
git init
git add .
git commit -m "Acalanto — avaliação de dor neonatal"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/acalanto.git
git push -u origin main
```

## ▲ Deploy no Vercel

**Opção A — pelo painel web (mais simples):**
1. Suba o projeto para o GitHub (passo acima)
2. Acesse [vercel.com/new](https://vercel.com/new)
3. Importe o repositório
4. Framework Preset: **Other** (ou deixe "no framework detected")
5. Não é necessário configurar Build Command nem Output Directory — é um site estático
6. Clique em **Deploy**

**Opção B — pela CLI:**
```bash
npm install -g vercel
vercel login
vercel --prod
```

O `vercel.json` incluído já configura cache de longa duração para as fontes (`immutable`) e URLs limpas.

## 🎨 Design system

As cores, tipografia, espaçamentos e componentes seguem um design system próprio (`assets/css/acalanto.css`), com paleta em **OKLCH** (rosa/lavanda/verde-água), tipografia **Poppins** (títulos) + **Inter** (corpo/dados), modo escuro nativo e alvos de toque de 48px mínimo (uso com luvas, em contexto de urgência).

## 🩺 Sobre a escala NIPS

A **Neonatal Infant Pain Scale** avalia 6 parâmetros comportamentais e fisiológicos (expressão facial, choro, padrão respiratório, braços, pernas, estado de consciência), somando um escore de 0 a 7. Escores acima de 3 costumam indicar dor. Consulte sempre o protocolo clínico da sua instituição.

## 📄 Licença

MIT — veja [LICENSE](LICENSE).
