---
title: Mobile · Tela de configurações
category: Mobile + estado
difficulty: média
---
Build a mobile settings screen, pixel-perfect, with working toggles and a dark mode, following this specification exactly.

DELIVERABLE
- One file named index.html in the current directory, with all CSS in one <style> tag and all JavaScript in one <script> tag. Plain HTML, CSS and JavaScript only.
- No external resources of any kind: no CDNs, no web fonts, no images, no icon libraries.
- Font for all text: font-family: Arial, Helvetica, sans-serif.
- Start the CSS with this reset: *{box-sizing:border-box;margin:0;padding:0}
- Use exactly the colors, sizes, text and behavior below. Do not add any element, text, icon, status bar, navigation bar or behavior that is not described. "A/B" for font means font-size A, line-height B.

PAGE AND SCREEN
- body: background #E5E7EB, min-height 100vh, the screen centered horizontally and vertically.
- Screen: a container 390px wide and 844px tall, border-radius 32px, overflow-y auto, box-shadow 0 10px 30px rgba(0,0,0,0.12), background #F2F2F7.
- When the viewport is narrower than 430px, the screen fills the viewport (100vw x 100vh) with border-radius 0 and no shadow.

CONTENT (top to bottom)
1. Title "Settings": padding 56px 20px 8px, 34px/41px, weight 700, color #000000.
2. Profile card: margin 16px 16px 0, background #FFFFFF, border-radius 12px, padding 12px 16px, flex row, align-items center, gap 14px.
   - Avatar: 60x60 circle, background #5856D6, initials "JR" centered at 24px, weight 600, color #FFFFFF.
   - Middle (flex 1): name "Jordan Reyes" at 20px/25px, weight 600, color #000000; below it "Account, security & backup" at 13px/18px, color #6B7280.
   - Right: chevron character "›" at 22px, color #C7C7CC.
3. Group "PREFERENCES" (margin-top 32px).
4. Group "STORAGE" (margin-top 32px).
5. Version line: margin-top 24px, padding-bottom 32px, centered, "Version 4.2.0 (318)" at 13px/18px, color #8E8E93.

GROUP STYLE
- Section label: padding 0 32px, margin-bottom 6px, 13px/18px, uppercase, color #6D6D72.
- Group card: margin 0 16px, background #FFFFFF, border-radius 12px, overflow hidden.
- Row: height 48px, padding 0 16px, flex row, align-items center. Between rows there is a 1px separator, color #E5E5EA, starting 60px from the left edge of the card and extending to the right edge (no separator after the last row).
- Row icon: 30x30, border-radius 8px, the given background color, with the given single letter centered at 15px, weight 700, color #FFFFFF.
- Row label: margin-left 14px, flex 1, 17px/22px, color #000000.
- Right side value text: 17px, color #8E8E93. A chevron is the character "›" at 22px, color #C7C7CC, margin-left 8px.

PREFERENCES ROWS (in order)
- Icon #FF9500, letter "N", label "Notifications", toggle ON.
- Icon #34C759, letter "S", label "Sound effects", toggle ON.
- Icon #5856D6, letter "D", label "Dark mode", toggle OFF.
- Icon #007AFF, letter "L", label "Language", value "English", chevron.

STORAGE ROWS (in order)
- Icon #8E8E93, letter "C", label "Clear cache", value "248 MB". Clicking this row changes the value to "0 MB" (permanent until reload).
- Icon #FF2D55, letter "B", label "Backups", value "Weekly", chevron.

TOGGLE
- 51x31, border-radius 999px. Off background #E9E9EA, on background #34C759.
- Knob: 27x27 white circle, 2px from the top and from the left edge (off) or right edge (on), box-shadow 0 2px 4px rgba(0,0,0,0.2).
- Knob position and background animate with a 200ms transition.
- Clicking anywhere on the row flips the toggle. Each toggle has role="switch" and an aria-checked attribute that reflects its state.

DARK MODE
- When the "Dark mode" toggle is ON, these colors change; everything else stays the same:
  - Screen background #000000. Title, names and row labels #FFFFFF.
  - Profile card and group cards #1C1C1E. Separators #38383A.
  - Section labels, the profile subtitle and the version line #8E8E93. Toggle off background #39393D.
- Turning it OFF restores the light colors.
=== CHECKLIST ===
- Um único index.html, sem recursos externos e sem barra de status ou navegação extra
- Tela de 390x844 com raio de 32px e sombra, centralizada sobre fundo #E5E7EB
- Abaixo de 430px a tela ocupa o viewport inteiro, sem raio e sem sombra
- Título "Settings" com 34px, em negrito
- Card de perfil: avatar roxo "JR" de 60px, nome, subtítulo e chevron
- Rótulos "PREFERENCES" e "STORAGE" em maiúsculas cinza
- Linhas de 48px com ícone de 30px, a letra e a cor certas
- Separadores começando a 60px da borda esquerda, sem separador na última linha
- Estados iniciais: Notifications e Sound ligados, Dark mode desligado
- Toggle de 51x31, verde quando ligado, com bolinha branca animada (~200ms)
- Clicar em qualquer ponto da linha alterna o toggle; aria-checked acompanha
- Ligar o Dark mode aplica fundo preto, cards #1C1C1E e textos brancos; desligar restaura
- Clicar em "Clear cache" muda 248 MB para 0 MB
- Language mostra "English ›" e Backups mostra "Weekly ›"
- Rodapé "Version 4.2.0 (318)" centralizado
