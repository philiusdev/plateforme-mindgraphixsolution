import { assertEquals } from "jsr:@std/assert";
import { fasoModeAccountAction } from "./fasomode-account-action.ts";

Deno.test("FasoMode login provisions a new customer account before sending the link", () => {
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
