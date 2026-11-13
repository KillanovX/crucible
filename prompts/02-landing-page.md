---
title: Página · Landing page SaaS
category: Página
difficulty: média
---
Build a marketing landing page for a fictional company called Fernway, pixel-perfect, following this specification exactly.

DELIVERABLE
- One file named index.html in the current directory, with all CSS in one <style> tag. No JavaScript.
- No external resources of any kind: no CDNs, no web fonts, no images, no icon libraries.
- Font for all text: font-family: Arial, Helvetica, sans-serif.
- Start the CSS with this reset: *{box-sizing:border-box;margin:0;padding:0}
- Use exactly the colors, sizes and text below. Do not add any element, text, icon, image, animation, shadow, gradient or section that is not described. "A/B" for font means font-size A, line-height B. All links use href="#" and have no underline.
- Breakpoint: "mobile" means viewport width below 768px. Everything not mentioned for mobile stays the same.

COLORS
- Primary #4F46E5, text #0B1220, muted text #5B6474, page background #FFFFFF, alternate background #F6F7FB, borders #E6E8EF.

LAYOUT CONTAINER
- Every section's content sits inside a container: max-width 1200px, centered, padding 0 24px.

1. NAVIGATION BAR
- Height 72px, border-bottom 1px solid #E6E8EF. Container is a flex row, align-items center, justify-content space-between.
- Left, logo: a 28x28 square with border-radius 8px and background #4F46E5, then 10px gap, then the text "Fernway" at 20px, weight 700, color #0B1220.
- Center: links "Product", "Pricing", "Customers", "Docs", 15px, weight 500, color #5B6474, gap 32px between them. On hover the color is #0B1220.
- Right, flex row with gap 20px: text link "Log in" (15px, weight 600, color #0B1220), then a button "Get started": height 40px, padding 0 18px, background #4F46E5, color #FFFFFF, 15px, weight 600, border-radius 8px, no border.
- Mobile: hide the center links and "Log in"; keep the logo and the "Get started" button.

2. HERO
- Padding 96px 0 80px. All content centered (text-align center).
- Pill: inline-block, text "New · Automated reconciliation", 13px, weight 600, color #4F46E5, background #EEF0FF, padding 6px 12px, border-radius 999px.
- h1: "Close your books in days, not weeks.", margin 24px auto 0, max-width 840px, 64px/72px, weight 800, letter-spacing -0.02em, color #0B1220. Mobile: 40px/48px.
- Paragraph: "Fernway connects your bank, billing and ledger so finance teams can reconcile every transaction automatically.", margin 20px auto 0, max-width 640px, 20px/30px, color #5B6474.
- Buttons row: margin-top 36px, flex, justify-content center, gap 12px.
  - Primary: "Start free trial", height 52px, padding 0 24px, background #4F46E5, color #FFFFFF, 16px, weight 600, border-radius 10px, no border.
  - Secondary: "Book a demo", same size and font, background #FFFFFF, color #0B1220, border 1px solid #E6E8EF.
  - Mobile: the two buttons stack vertically, each width 100% with max-width 360px, centered.
- Note: "No credit card required · 14-day trial", margin-top 16px, 14px/20px, color #5B6474.

3. LOGOS BAND
- Background #F6F7FB, padding 40px 0, text-align center.
- Label: "Trusted by finance teams at", 13px, weight 600, uppercase, letter-spacing 0.08em, color #5B6474.
- Row: margin-top 20px, flex, justify-content center, flex-wrap wrap, gap 48px (mobile: gap 24px). Five company names as plain text, each 20px, weight 700, color #9AA1AE, in this order: Halcyon, Brightwater, Northpeak, Quillfield, Tessaract.

4. FEATURES
- Padding 96px 0.
- h2: "Everything finance needs in one place", centered, 40px/48px, weight 800, color #0B1220.
- Subtitle: "Replace spreadsheets and manual matching with one connected workflow.", margin-top 12px, centered, 18px/28px, color #5B6474.
- Grid: margin-top 56px, 3 equal columns, gap 24px. Mobile: 1 column.
- Each card: background #FFFFFF, border 1px solid #E6E8EF, border-radius 14px, padding 28px, text-align left.
  - Number box: 44x44, border-radius 10px, background #EEF0FF, with the number centered at 15px, weight 700, color #4F46E5.
  - Title: margin-top 20px, 18px/26px, weight 700, color #0B1220.
  - Text: margin-top 8px, 15px/24px, color #5B6474.
- Cards, in order:
  - "01" · "Bank sync" · "Connect 10,000+ banks and pull transactions every hour, with no CSV exports."
  - "02" · "Auto-matching" · "Match payments to invoices with rules you control and review only the exceptions."
  - "03" · "Audit trail" · "Every change is logged with who, what and when, ready for your auditors."

5. CALL TO ACTION
- Inside the container, a block with background #0B1220, border-radius 20px, padding 56px 48px, flex row, align-items center, justify-content space-between. The section has margin-bottom 96px.
- Left: "Ready to close faster?" at 32px/40px, weight 800, color #FFFFFF; below it, margin-top 8px, "Start your 14-day free trial today." at 17px/26px, color #AEB4C2.
- Right: button "Get started", height 52px, padding 0 28px, background #FFFFFF, color #0B1220, 16px, weight 700, border-radius 10px, no border.
- Mobile: flex column, gap 24px, text-align center, padding 40px 24px.

6. FOOTER
- border-top 1px solid #E6E8EF, padding 32px 0. Container is a flex row, align-items center, justify-content space-between.
- Left: "© 2026 Fernway, Inc." 14px, color #5B6474.
- Right: links "Privacy", "Terms", "Contact", 14px, color #5B6474, gap 24px.
- Mobile: flex column, gap 16px, centered.
=== CHECKLIST ===
- Um único index.html, sem JS e sem recursos externos
- Nav de 72px com logo (quadrado roxo + "Fernway"), 4 links centrais, "Log in" e botão "Get started"
- No mobile (<768px) os links do meio e o "Log in" somem
- Pílula "New · Automated reconciliation" roxa
- H1 exato com 64px (40px no mobile) e letter-spacing negativo
- Parágrafo do hero exato, limitado a 640px
- Dois botões lado a lado (empilhados no mobile, até 360px de largura)
- Nota "No credit card required · 14-day trial"
- Faixa de logos com fundo #F6F7FB e 5 nomes como texto cinza, na ordem certa
- Seção de features com título, subtítulo e 3 cards (1 coluna no mobile)
- Cards com caixa numerada 01/02/03, títulos e textos exatos
- Bloco de CTA escuro (#0B1220) com raio de 20px e botão branco à direita (empilhado no mobile)
- Rodapé com © à esquerda e 3 links à direita (em coluna no mobile)
- Container de no máximo 1200px com padding lateral de 24px em todas as seções
- Nenhuma imagem, ícone, gradiente, sombra ou seção extra
