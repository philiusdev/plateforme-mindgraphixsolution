import { assertEquals } from "jsr:@std/assert";
import { fasoModeAccountAction } from "./fasomode-account-action.ts";

Deno.test("FasoMode login refuses an unregistered email without creating an account", () => {
  assertEquals(fasoModeAccountAction(false), "reject_unregistered");
});

Deno.test("FasoMode login sends the same link flow to a registered account", () => {
  assertEquals(fasoModeAccountAction(true), "send_link");
});
