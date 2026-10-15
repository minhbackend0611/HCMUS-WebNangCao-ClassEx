import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarioNames, runScenario } from '../scripts/scenarios.js';
for (const name of scenarioNames)
  test(name, { timeout: 30000 }, async () => {
    const result = await runScenario(name);
    assert.equal(result.passed, true, result.failure);
    assert.ok(result.requests.length > 0);
    result.requests.forEach((request, index) => {
      assert.equal(request.step, index + 1);
      assert.ok(request.purpose.length > 15, 'Each request explains its purpose');
      assert.ok(request.before, 'Observed snapshot before request');
      assert.ok(request.after, 'Observed snapshot after response');
    });
    if (['inventory-concurrent-replay', 'refresh-concurrent'].includes(name)) {
      assert.equal(result.requests.filter((request) => request.concurrent).length, 2);
    }
  });
