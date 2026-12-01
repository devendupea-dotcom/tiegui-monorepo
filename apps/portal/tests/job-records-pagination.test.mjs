import test from "node:test";
import assert from "node:assert/strict";
import {
  jobRecordsPage,
  JOB_RECORDS_PAGE_SIZE,
} from "../lib/job-records-pagination.ts";

test("job records can navigate a thousand results in bounded pages", () => {
  assert.equal(JOB_RECORDS_PAGE_SIZE, 30);
  assert.deepEqual(jobRecordsPage("34", 1000), {
    page: 34,
    total: 1000,
    pageCount: 34,
    offset: 990,
  });
  assert.equal(jobRecordsPage("999999999", 1000).page, 34);
  assert.equal(jobRecordsPage("0", 1000).page, 1);
  assert.equal(jobRecordsPage("1.2", 1000).page, 1);
  assert.deepEqual(jobRecordsPage("1", 0), {
    page: 1,
    total: 0,
    pageCount: 1,
    offset: 0,
  });
});
