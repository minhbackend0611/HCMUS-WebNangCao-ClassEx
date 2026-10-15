import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarioNames, runScenario } from '../scripts/scenarios.js';
for (const name of scenarioNames)
  test(name, { timeout: 30000 }, async () => {
    const result = await runScenario(name);
    assert.equal(result.passed, true, result.failure);
    assert.ok(result.requests.length > 0);
    assert.ok(result.assertions.length > 0, 'Record actual executed assertions');
    assert.ok(
      result.assertions.every((a) => a.passed),
      'Recorded verdicts reflect successful checks',
    );
    result.requests.forEach((request, index) => {
      assert.equal(request.step, index + 1);
      assert.ok(request.expectedStatuses?.length, 'Explicit request status expectation');
      assert.ok(
        request.expectedStatuses.includes(request.status),
        'Observed status matches declared scenario expectation',
      );
      assert.ok(request.purpose.length > 15, 'Each request explains its purpose');
      assert.ok(request.before, 'Observed snapshot before request');
      assert.ok(request.after, 'Observed snapshot after response');
      assert.ok(request.requestHeaders, 'Sanitized request headers recorded');
      assert.ok(Object.hasOwn(request, 'responseBody'), 'Observed response recorded');
      if (request.requestHeaders.authorization)
        assert.ok(request.jwt?.exp, 'Actual submitted JWT expiry recorded');
      if (request.status === 401)
        assert.ok(
          result.events.some(
            (event: any) =>
              event.requestId === request.requestId &&
              (event.reason || event.result === 'already_seen'),
          ),
          'Rejection reason correlated to actual request',
        );
    });
    if (['inventory-concurrent-replay', 'refresh-concurrent'].includes(name)) {
      assert.equal(result.requests.filter((request) => request.concurrent).length, 2);
    }
  });
