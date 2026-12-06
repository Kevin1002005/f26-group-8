// Report details go to the ScoutSearch review queue and aren't saved in this browser.
import { api } from "../api.js";

export const reportReasons = [
  ["scam", "It looks like a scam"],
  ["asks-for-money", "It asks students for money"],
  ["asks-for-personal-info", "It asks for sensitive personal information"],
  ["not-for-students", "It isn't for students"],
  ["wrong-details", "The listing details are wrong"],
  ["offensive", "It has offensive content"],
  ["other", "Something else"],
];

export function reportListing(jobId, reason, details, account) {
  return api("/reports", {
    method: "POST",
    body: JSON.stringify({ job_id: jobId, reason, details }),
    asUser: account,
  });
}
