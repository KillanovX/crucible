// node count-words.js <arquivo> → imprime o número de palavras
const fs = require('fs');
const text = fs.readFileSync(process.argv[2], 'utf8');
console.log(text.split(/\s+/).filter(Boolean).length);
