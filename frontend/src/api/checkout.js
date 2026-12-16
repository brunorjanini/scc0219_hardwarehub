//checkout (POST/checkout).
//the server uses prices from the database, decrements inventory atomically, records the order and clears the cart.

import { http } from "./http";

export function submitCheckout(payload) {
    return http.post("/checkout", payload);
}