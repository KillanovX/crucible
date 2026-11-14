---
title: Dados · Limpeza de CSV de vendas
category: Dados
type: data
difficulty: média
---
The file vendas.csv in the current directory is a messy export of coffee-shop orders. Clean it, summarize it and chart it, following this specification exactly. The outputs will be checked automatically against a hidden answer key.

INPUT: vendas.csv (do not modify it)
Columns: pedido, data, cliente, regiao, produto, quantidade, preco_unitario. It is a standard CSV: fields containing commas are quoted.
Known problems and the rule for each:
- pedido (order id): may be lowercase or have surrounding spaces. Normalize to uppercase without spaces, like P-00042.
- data (date): mixed formats YYYY-MM-DD, DD/MM/YYYY, DD.MM.YYYY and D/M/YYYY (day always comes before month). Output YYYY-MM-DD.
- cliente (customer): trim and collapse repeated inner spaces into one. Keep everything else as is.
- regiao (region): inconsistent case, spaces and hyphens. Map to exactly one of: Norte, Nordeste, Centro-Oeste, Sudeste, Sul.
- produto (product): trim only.
- quantidade (quantity): may have spaces. It must be a positive integer; otherwise the row is invalid.
- preco_unitario (unit price): formats like 1234.50, 1.234,50, R$ 1.234,50, R$249,0 or 89,90. Remove "R$" and spaces; when the value has a comma, dots are thousands separators and the comma is the decimal separator; otherwise the dot is the decimal separator. Empty or non-numeric means the row is invalid.
- Invalid rows are dropped.
- Duplicates: some orders appear more than once (same normalized order id, possibly formatted differently). Keep only the first occurrence in file order.

OUTPUT 1: clean.csv
- Header exactly: order_id,date,customer,region,product,quantity,unit_price,total
- One row per valid, unique order, sorted by order_id ascending.
- quantity as an integer; unit_price and total with exactly 2 decimals, dot as decimal separator, no thousands separator. total = quantity × unit_price, rounded to 2 decimals.
- Standard CSV quoting: quote a field when it contains a comma or a double quote. UTF-8, no BOM.

OUTPUT 2: summary.json
{
  "rows_in": <number of data rows in vendas.csv, header excluded>,
  "rows_out": <rows in clean.csv>,
  "duplicates_removed": <n>,
  "invalid_removed": <n>,
  "revenue_total": <sum of total>,
  "revenue_by_region": {"Norte": <sum>, "Nordeste": <sum>, "Centro-Oeste": <sum>, "Sudeste": <sum>, "Sul": <sum>},
  "revenue_by_month": {"2026-01": <sum>, ...one key per month present, chronological},
  "top_product": {"name": "<product with the highest revenue>", "revenue": <its revenue>}
}
All money values are JSON numbers rounded to 2 decimals.

OUTPUT 3: chart.svg
- A standalone SVG bar chart of revenue by month: viewBox="0 0 720 400", white background, one <rect> bar per month in chronological order, bar heights proportional to revenue, the month label (YYYY-MM) under each bar and the value above each bar.
- No external resources, no scripts.

Write the code that produces the outputs (any language available on this machine, standard library only) and keep it in this directory. Run it so the three output files exist when you finish.
=== CHECKLIST ===
- Código da limpeza mantido no diretório e roda de novo sem erro
- Regras implementadas de forma genérica (não com casos escritos à mão por linha)
- Gráfico legível: rótulos dos meses e valores sem sobreposição
- vendas.csv original intacto
