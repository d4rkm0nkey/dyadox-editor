# Architecture

The Lumora shop consists of a web shop, an order service and a warehouse system. Payment and shipping are handled by external partners.

![System context](Architecture/system-context.viz)

## Principles

1. The **order service** is the only source of the order status.
2. External systems are only connected asynchronously, except for payment.
3. Every service has its own database.

## Services

| Service | Responsibility | Team |
|---|---|---|
| Web shop | Catalog, cart, checkout | Frontend |
| Order service | Orders, status, invoices | Order |
| Warehouse | Stock, picking | Logistics |

Details on the order service: [Order service](Architecture/Order-service.md)
