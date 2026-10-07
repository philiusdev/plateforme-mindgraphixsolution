import { assertEquals } from "jsr:@std/assert";
import { fasoModeAccountAction, fasoModeEmailAction } from "./fasomode-account-action.ts";

Deno.test("FasoMode login provisions a new customer before sending confirmation", () => {
  assertEquals(fasoModeAccountAction("login", false), "create_customer_then_send_link");
});

Deno.test("FasoMode login sends the same link flow to a registered account", () => {
  assertEquals(fasoModeAccountAction("login", true), "send_link");
});

Deno.test("legacy explicit signup rejects an already registered account", () => {
  assertEquals(fasoModeAccountAction("signup", true), "reject_existing_signup");
});

Deno.test("signup intent provisions an unregistered customer", () => {
  assertEquals(fasoModeAccountAction("signup", false), "create_customer_then_send_link");
});

Deno.test("email delivery uses signup confirmation only for unconfirmed users", () => {
  assertEquals(fasoModeEmailAction(false), "signup");
  assertEquals(fasoModeEmailAction(true), "magiclink");
});
