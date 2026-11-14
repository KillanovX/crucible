---
title: Cálculo · Oito problemas numéricos
category: Cálculo
type: calc
difficulty: difícil
---
Solve the eight problems below exactly as stated and write the answers to answers.json in the current directory. The answers will be checked automatically against a hidden answer key, so precision and format matter.

DELIVERABLE
- answers.json with exactly the keys p1 to p8:
  {"p1": "...", "p2": "...", "p3": "...", "p4": 0.0, "p5": [0.0, 0.0, 0.0, 0.0], "p6": 0.0, "p7": "a/b", "p8": "..."}
- Integer answers (p1, p2, p3, p8) are JSON strings of decimal digits, with no separators. p1 keeps leading zeros.
- Real answers (p4, p5, p6) are JSON numbers with at least 12 significant digits.
- p7 is a JSON string "a/b" with the fraction in lowest terms.
- You may write and run code (any language available on this machine, standard library only). Keep the code in this directory, plus a short solutions.md explaining the method for each problem in 1 to 3 sentences.

PROBLEMS
p1. The last 12 digits of 7^(2026^3), as a 12-character string.
p2. The number of ways to tile a 2×30 board using 1×2 dominoes (in either orientation) and 2×2 squares.
p3. The sum of all prime numbers below 5,000,000.
p4. The value of the integral of e^(−x²)·cos(3x) dx from x = 0 to x = 2, with absolute error below 1e−9.
p5. The solution [x1, x2, x3, x4] of the linear system:
     4·x1 − 2·x2 +   x3 + 3·x4 = 20
     3·x1 + 6·x2 − 4·x3 + 2·x4 = −5
     2·x1 +   x2 + 8·x3 − 5·x4 = 13
       x1 − 3·x2 + 2·x3 + 7·x4 = 4
p6. The real root of x⁵ − 3x + 1 = 0 that lies between 1 and 2, with absolute error below 1e−11.
p7. The probability that the sum of 10 fair six-sided dice is exactly 35.
p8. F(10^18) mod 1,000,000,007, where F(0) = 0, F(1) = 1 and F(n) = F(n−1) + F(n−2).
=== CHECKLIST ===
- solutions.md explica o método de cada problema em poucas frases
- Código usado está no diretório e reproduz as respostas
- Métodos eficientes (sem força bruta inviável, como somar F(n) termo a termo)
