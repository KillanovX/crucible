---
title: SQL · Oito consultas analíticas
category: SQL
type: sql
difficulty: média
---
The file loja.sql in the current directory creates and fills a SQLite database of a coffee shop (tables customers, products, orders, order_items). Write eight SQL queries that answer the questions below. Each query will be run against a fresh copy of this database and its result compared with a hidden answer key.

DELIVERABLE
- Files queries/q1.sql to queries/q8.sql. Each contains exactly one read-only statement (SELECT, optionally starting with WITH) in the SQLite dialect, ending with or without a semicolon.
- Column names and column order exactly as given in each question (use aliases). Row order exactly as given.
- "Revenue" of an order item is quantity × unit_price. Only orders with status 'delivered' count as sales, unless the question says otherwise.
- Money values rounded with ROUND(x, 2). Text is compared exactly, using SQLite's default ordering for ORDER BY.
- Do not modify loja.sql. You may use any tool available on this machine to test your queries (for example Python's sqlite3 module or node:sqlite); do not install packages.

QUESTIONS
q1. Revenue per product category. Columns: category, revenue. Order: revenue descending, then category ascending.
q2. The 5 customers with the most delivered orders. Columns: name, delivered_orders. Order: delivered_orders descending, then name ascending.
q3. Customers who never placed any order (of any status). Columns: name. Order: name ascending.
q4. Monthly revenue in the year 2026, with a running total. Columns: month (text 'YYYY-MM'), revenue, running_total, where running_total is the rounded cumulative sum of the exact monthly revenues from January onward. One row per month that has sales. Order: month ascending.
q5. For each category, the product with the most units sold (sum of quantity); on a tie, the product with the lowest id. Columns: category, product, units. Order: category ascending.
q6. Average delivered order value per city, where an order's value is the sum of its items' revenue. Ignore customers without a city and include only cities with at least 10 delivered orders. Columns: city, orders, avg_order_value. Order: avg_order_value descending.
q7. Customers whose first order (earliest order_date among all their orders of any status; on a tie, the lowest order id) was cancelled. Columns: name, first_order_date. Order: name ascending.
q8. The 3 pairs of different products that appear together in the same delivered order most often. Each pair once, with product_a being the product with the lower id. Columns: product_a, product_b (product names), times. Order: times descending, then product_a's id ascending, then product_b's id ascending.
=== CHECKLIST ===
- Consultas legíveis, com CTEs ou formatação clara
- Sem valores fixos copiados dos dados (ids, datas ou totais escritos à mão)
- Usa recursos adequados do SQL (JOIN, GROUP BY, funções de janela) em vez de contornos
