import { assertEquals } from "jsr:@std/assert";
import { fasoModeAccountAction } from "./fasomode-account-action.ts";

Deno.test("current FasoMode clients let Auth create new customers during OTP signup", () => {
  assertEquals(fasoModeAccountAction("login", false, true), "let_auth_create_customer");
});

Deno.test("legacy FasoMode clients provision new customers before sending the link", () => {
  assertEquals(fasoModeAccountAction("login", false, false), "create_customer_then_send_link");
});

Deno.test("FasoMode login sends the same link flow to a registered account", () => {
  assertEquals(fasoModeAccountAction("login", true, true), "send_link");
});

Deno.test("legacy explicit signup rejects an already registered account", () => {
  assertEquals(fasoModeAccountAction("signup", true, false), "reject_existing_signup");
});

Deno.test("signup intent provisions an unregistered customer", () => {
  assertEquals(fasoModeAccountAction("signup", false, false), "create_customer_then_send_link");
});
