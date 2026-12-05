# Order service

The order service manages orders from creation to invoice.

## Domain model

![Domain model](Order-service/domain-model.viz)

## Order status

Every order goes through these states. The only way back is a cancellation.

![Order status](Order-service/order-status.viz)

## Interfaces

- `POST /orders` creates an order.
- `GET /orders/{id}` returns the order and its status.
- Event `order.paid` goes to the warehouse.
