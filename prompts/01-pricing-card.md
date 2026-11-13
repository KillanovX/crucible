---
title: Componente · Card de preço
category: Componente
difficulty: fácil
---
Build a single pricing card, pixel-perfect, following this specification exactly.

DELIVERABLE
- One file named index.html in the current directory, with all CSS in one <style> tag. No JavaScript.
- No external resources of any kind: no CDNs, no web fonts, no images, no icon libraries.
- Font for all text: font-family: Arial, Helvetica, sans-serif.
- Start the CSS with this reset: *{box-sizing:border-box;margin:0;padding:0}
- Use exactly the colors, sizes and text below. Do not add any element, text, icon, animation, shadow, hover effect or section that is not described. "A/B" for font means font-size A, line-height B.

PAGE
- body: background #F3F4F6, min-height 100vh, the card centered horizontally and vertically (flexbox).

CARD
- Width 360px; height defined by its content. Background #FFFFFF, border 1px solid #E5E7EB, border-radius 16px, padding 32px, box-shadow 0 1px 2px rgba(17,24,39,0.06).
- When the viewport is narrower than 400px, the card width becomes calc(100% - 32px).

CARD CONTENT (top to bottom)
1. Badge: inline-block, text "MOST POPULAR", 12px/16px, weight 700, letter-spacing 0.08em, color #1D4ED8, background #DBEAFE, padding 4px 10px, border-radius 999px.
2. Plan name (h2): "Team", margin-top 16px, 24px/32px, weight 700, color #111827.
3. Description (p): "For growing teams that need shared workspaces.", margin-top 8px, 15px/22px, weight 400, color #4B5563.
4. Price row: margin-top 24px, display flex, align-items baseline, gap 6px. First "$24" at 48px/56px, weight 700, color #111827; then "/ user / month" at 15px/22px, weight 400, color #6B7280.
5. Button: margin-top 24px, width 100%, height 48px, background #1D4ED8, color #FFFFFF, 16px, weight 600, border none, border-radius 10px, cursor pointer, text "Start free trial". On hover the background is #1E40AF. On :focus-visible: outline 3px solid #93C5FD with outline-offset 2px.
6. Divider: margin-top 32px, height 1px, background #E5E7EB, no border.
7. List heading: "Everything in Starter, plus:", margin-top 24px, 14px/20px, weight 600, color #111827.
8. Feature list (ul, no bullets): margin-top 16px, flex column, gap 12px. Each item is a flex row, align-items center, gap 12px, with a 20x20 icon followed by the text at 15px/22px, color #374151. Items in this order:
   - Unlimited projects
   - Shared team workspaces
   - Role-based permissions
   - Priority email support
   - 99.9% uptime SLA
   Icon (identical for every item), inline exactly as:
   <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="#DCFCE7"/><path d="M6 10.5l2.5 2.5L14 7.5" stroke="#15803D" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
9. Footnote: "Billed annually. Cancel anytime.", margin-top 24px, 13px/18px, color #6B7280, text-align center.
=== CHECKLIST ===
- Um único index.html, sem recursos externos (fontes, CDN, imagens)
- Card de 360px centralizado na horizontal e na vertical sobre fundo #F3F4F6
- Card: borda #E5E7EB, raio 16px, padding 32px, sombra sutil
- Badge "MOST POPULAR" azul (#1D4ED8 sobre #DBEAFE), em formato de pílula
- "Team" 24px em negrito, com a descrição exata abaixo
- Preço "$24" em 48px alinhado pela base com "/ user / month" cinza
- Botão azul de largura total, 48px de altura, texto "Start free trial"
- Hover do botão escurece para #1E40AF
- Divisor de 1px a 32px do botão
- Título "Everything in Starter, plus:" presente
- 5 itens na ordem certa, com ícone de check verde de 20px e gap de 12px
- Rodapé "Billed annually. Cancel anytime." centralizado
- Abaixo de 400px o card ocupa a largura menos 32px
- Nenhum elemento, texto ou efeito extra além do especificado
