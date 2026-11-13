---
title: Formulário · Login com validação
category: Formulário + lógica
difficulty: média
---
Build a sign-in page for a fictional product called Orbitly, pixel-perfect and with the exact behavior described below.

DELIVERABLE
- One file named index.html in the current directory, with all CSS in one <style> tag and all JavaScript in one <script> tag. Plain HTML, CSS and JavaScript only.
- No external resources of any kind: no CDNs, no web fonts, no images, no icon libraries. No network requests.
- Font for all text: font-family: Arial, Helvetica, sans-serif.
- Start the CSS with this reset: *{box-sizing:border-box;margin:0;padding:0}
- Use exactly the colors, sizes, text and behavior below. Do not add any element, text, icon, animation, or behavior that is not described. "A/B" for font means font-size A, line-height B. All links use href="#".

LAYOUT
- The page is exactly the viewport height (100vh) and is split into two columns of equal width.
- When the viewport is narrower than 1024px, the left column is hidden and the right column takes the full width.

LEFT COLUMN (brand panel)
- Background #0F172A, padding 64px, flex column, justify-content space-between.
- Top: flex row, align-items center, gap 16px:
  - Logo mark: 40x40, border-radius 10px, background #22D3EE, with the letter "O" centered at 20px, weight 700, color #0F172A.
  - Text "Orbitly" at 22px, weight 700, color #F8FAFC.
- Bottom:
  - Quote: “We cut our onboarding time in half within the first month.” (with the curly quotation marks), 28px/38px, weight 600, color #F8FAFC, max-width 480px.
  - Attribution: "Dana Whitfield — Head of Operations, Larkspur", margin-top 24px, 16px/24px, color #94A3B8.

RIGHT COLUMN
- Background #FFFFFF. The form block is centered horizontally and vertically. Form block width 380px (max-width calc(100% - 48px)).
- Heading h1: "Sign in", 30px/38px, weight 700, color #0F172A.
- Subtitle: "Welcome back. Enter your details below.", margin-top 8px, 16px/24px, color #475569.
- Fields start margin-top 32px. Each field group has margin-bottom 20px and contains:
  - Label: 14px/20px, weight 600, color #0F172A, margin-bottom 6px, display block, linked to its input with for/id.
  - Input: width 100%, height 44px, padding 0 14px, border 1px solid #CBD5E1, border-radius 8px, 16px, color #0F172A. Placeholder color #94A3B8.
  - Focus state: border-color #0891B2, box-shadow 0 0 0 3px #CFFAFE, outline none.
  - Error state: border-color #DC2626, and an error message below the input: margin-top 6px, 13px/18px, color #DC2626. When the error state and focus state apply at the same time, the border stays #DC2626 and the box-shadow is 0 0 0 3px #FEE2E2.
- Field 1: label "Email", input type email, id "email", placeholder "you@company.com".
- Field 2: label "Password", input type password, id "password", placeholder "At least 8 characters".
- Options row: flex, justify-content space-between, align-items center.
  - Left: checkbox 16x16 with accent-color #0891B2, then gap 8px, label "Remember me" at 14px, color #334155.
  - Right: link "Forgot password?" at 14px, weight 600, color #0891B2, no underline; underline on hover.
- Submit button: margin-top 24px, width 100%, height 44px, background #0891B2, color #FFFFFF, 16px, weight 600, border none, border-radius 8px, cursor pointer, text "Sign in". Hover background #0E7490.
- Footer line: margin-top 24px, centered, 14px, color #475569: "Don't have an account? " followed by the link "Sign up" (weight 600, color #0891B2, no underline).

BEHAVIOR
- Disable native browser validation (novalidate) and handle submit in JavaScript without reloading the page.
- On submit, validate both fields and show every error at once:
  - Email empty (after trimming spaces): "Email is required."
  - Email not empty but not matching /^[^\s@]+@[^\s@]+\.[^\s@]+$/: "Enter a valid email address."
  - Password empty: "Password is required."
  - Password shorter than 8 characters: "Password must be at least 8 characters."
- When the user types in a field that has an error, remove that field's error state and message immediately. Errors are only added on submit.
- If both fields are valid: the button text changes to "Signing in…", the button becomes disabled (opacity 0.6, cursor not-allowed, no hover change) and after exactly 1500 ms the whole form block is replaced by:
  - h1 "You're signed in" (same style as "Sign in")
  - paragraph "Redirecting is disabled in this demo." (same style as the subtitle, margin-top 8px).
=== CHECKLIST ===
- Um único index.html com CSS e JS inline, sem recursos externos
- Duas colunas iguais a 100vh; abaixo de 1024px a coluna esquerda some
- Painel esquerdo #0F172A com logo (quadrado ciano com "O") no topo e citação com aspas curvas + autor embaixo
- Formulário de 380px centralizado com título "Sign in" e subtítulo exatos
- Inputs de 44px, borda #CBD5E1, raio 8px e placeholders exatos
- Foco: borda ciano + anel #CFFAFE
- Linha com checkbox "Remember me" e link "Forgot password?" nas pontas
- Botão ciano de largura total; hover #0E7490
- Enviar vazio mostra "Email is required." e "Password is required." ao mesmo tempo
- E-mail inválido mostra "Enter a valid email address."
- Senha com menos de 8 caracteres mostra a mensagem exata de tamanho mínimo
- Digitar num campo com erro remove o erro só daquele campo
- Envio válido: botão vira "Signing in…" desabilitado (opacidade 0.6)
- Depois de ~1,5s o formulário é trocado por "You're signed in" + texto da demo
- A página não recarrega e não faz requisição de rede
