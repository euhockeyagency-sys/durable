const test = require("node:test");
const assert = require("node:assert/strict");
const { createServices } = require("../src/services");
const { deliverApplication } = require("../src/intake/notification-queue");

const adult = { id: "fixture", reference_code: "EHA-202612-ABCDEF", player_name: "Example", phone: "+1 (202) 555-0101", email: "adult@example.test" };
const config = { telegramBotToken: "mock-token", telegramChatId: "111", telegramConfigured: true, emailConfigured: false };
function fixture(mode) {
  const calls = [];
  const services = createServices(config, { telegramFetch: async (url, options) => {
    const action = url.split("/").at(-1);
    calls.push([action, JSON.parse(options.body)]);
    if (action === "getChat" && mode === "unavailable") throw new Error("test outage");
    const result = action === "getChat" ? { id: mode === "different" ? 222 : 111, type: mode === "group" ? "group" : "private" } : { message_id: 7 };
    return { ok: true, json: async () => ({ ok: true, result }) };
  } });
  return { calls, services };
}

test("Telegram adds the submitted WhatsApp and email only to the correct private chat", async () => {
  const f = fixture("private");
  assert.equal(await f.services.sendTelegram(adult, "Normal agent alert"), "7");
  assert.deepEqual(f.calls.map(([action]) => action), ["getChat", "sendMessage"]);
  const msg = f.calls[1][1].text;
  assert.match(msg, /WhatsApp \/ телефон: \+1 \(202\) 555-0101 \(https:\/\/wa\.me\/12025550101\)/);
  assert.match(msg, /Email: adult@example\.test/);
  assert.match(msg, /Normal agent alert/);
  const onlyEmail = fixture("private");
  await onlyEmail.services.sendTelegram({ ...adult, phone: "" }, "Alert");
  assert.doesNotMatch(onlyEmail.calls.at(-1)[1].text, /WhatsApp/);
  assert.match(onlyEmail.calls.at(-1)[1].text, /Email:/);
});

test("Telegram excludes the minor's details and uses guardian-provided contact only", async () => {
  for (const guardian of [{ is_minor: true }, { source: { applicant_type: "parent_guardian" } }]) {
    const f = fixture("private");
    await f.services.sendTelegram({ ...adult, ...guardian, parent_contact: "guardian@example.test; +1 202 555 0102" }, "Alert");
    const msg = f.calls.at(-1)[1].text;
    assert.match(msg, /guardian@example\.test/);
    assert.match(msg, /wa\.me\/12025550102/);
    assert.doesNotMatch(msg, /adult@example|555-0101/);
  }
  const absent = fixture("private");
  await absent.services.sendTelegram({ ...adult, is_minor: true }, "Alert");
  assert.deepEqual(absent.calls.map(([action]) => action), ["sendMessage"]);
  assert.equal(absent.calls[0][1].text, "Alert");
});

test("Telegram group, different chat or unavailable verification: ordinary alert only", async () => {
  for (const mode of ["group", "different", "unavailable"]) {
    const f = fixture(mode);
    await f.services.sendTelegram(adult, "Alert");
    assert.equal(f.calls.at(-1)[1].text, "Alert");
  }
});

test("Legacy notification schema still records delivery without sending twice", async () => {
  const writes = [];
  let sent = 0;
  const services = {
    sendTelegram: async () => { sent++; return "7"; },
    supabase: { from: table => {
      assert.equal(table, "application_notifications");
      return { insert: async row => {
        writes.push(row);
        return { error: Object.hasOwn(row, "attempts")
          ? { code: "PGRST204", message: "Could not find the 'attempts' column" } : null };
      } };
    } }
  };
  await deliverApplication(services, adult, config);
  assert.equal(sent, 1);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].status, "sent");
  assert.equal(writes[1].provider_id, "7");
  assert(!Object.hasOwn(writes[1], "attempts"));
  assert(!Object.hasOwn(writes[1], "next_attempt_at"));
});
