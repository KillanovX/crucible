---
title: Dados · Extração de mensagens para JSON
category: Dados
type: data
difficulty: média
---
The folder inbox/ in the current directory has 10 customer-service messages of a coffee shop (01.txt to 10.txt). Extract structured data from each one into a single JSON file, following this specification exactly. The result will be compared field by field with a hidden answer key.

DELIVERABLE
- extracted.json: a JSON array with exactly one object per message, sorted by file name. You may read the messages yourself or write code to help; do not install packages and do not modify inbox/.
- Each object has exactly these keys:
  {
    "file": "01.txt",
    "kind": "order" | "invoice" | "cancellation" | "other",
    "order_id": "GP-12345" or null,
    "customer_name": "First Last" or null,
    "customer_email": "name@domain" or null,
    "date": "YYYY-MM-DD" or null,
    "total": number or null,
    "currency": "BRL" | "USD" | "EUR" or null,
    "items": [{"sku": "ABC-123", "quantity": 2}, ...]
  }

FIELD RULES
- kind: "order" for a new or changed order, "invoice" for an invoice, "cancellation" for a cancelled order, "other" for anything else (newsletters, shipping notices, questions).
- Fill every field the message states, whatever the kind. Use null (or [] for items) when the message does not state it. Never guess or invent values.
- order_id: the order number, always "GP-" followed by 5 digits. Invoice numbers are not order ids.
- customer_name: the customer's full name in "First Last" order, without titles such as Sr., Sra. or Dr. Staff names are not customers.
- customer_email: the customer's address, in lowercase. Addresses at graoeprosa.example and mailing lists are never customer addresses.
- date: the date of the event the message reports: when the order was placed or changed, the invoice issued, the order cancelled or the package shipped.
- total: the final amount the message is about: the order total, the invoice amount due (after shipping and discounts) or the refunded amount. A JSON number, for example 1113.35. Promotional thresholds are not totals.
- currency: BRL for R$, USD for USD or US$, EUR for € or EUR; null when total is null.
- items: the SKU and quantity of every product listed, in the order they appear.
- When a message quotes or forwards an older message, extract only the newest information.
=== CHECKLIST ===
- Não inventou valores onde a mensagem não informa (nulls corretos)
- Se usou código, ele é genérico e não só uma tabela escrita à mão
- JSON bem formatado e fácil de revisar
