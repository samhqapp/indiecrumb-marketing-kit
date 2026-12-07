const number = '(\\d[\\d,]*)';
const karma = new RegExp(`^(?:at least |minimum )?${number}\\+? (?:Reddit )?karma$|^(?:Reddit )?karma(?: of|:)? (at least |over |more than )?${number}\\+?$`, 'i');
const age = new RegExp(`^(?:an? )?(?:account(?: age)?[: ]+)?(at least |older than |over |more than )?${number}\\+? (day|week|month|year)s?(?: old)?$`, 'i');
const daysPerUnit = { day: 1, week: 7, month: 30, year: 365 };
const numeric = (value) => Number(value.replaceAll(',', ''));

export function parseNeeds(text) {
  const result = { other: [] };
  const clauses = (text || '').match(/(?:\([^)]*\)|,(?=\d{3}\b)|\.(?!\s|$)|[^,;.!])+/g) || [];
  for (const clause of clauses.flatMap((part) => part.split(/\s+and\s+(?=(?:a\s+)?verified email|email verif|(?:an? )?account \d|\d+\+? (?:days?|karma))/i))) {
    const need = clause.trim();
    const points = need.match(karma);
    const ageMatch = need.match(age);
    if (points) {
      const required = numeric(points[1] || points[3]) + Number(/over|more/.test(points[2]?.toLowerCase() || ''));
      result.karma = Math.max(result.karma ?? 0, required);
    } else if (ageMatch) {
      const required = numeric(ageMatch[2]) * daysPerUnit[ageMatch[3].toLowerCase()];
      result.ageDays = Math.max(result.ageDays ?? 0, required + Number(/older|over|more/.test(ageMatch[1]?.toLowerCase() || '')));
    } else if (/^(?:(?:a )?verified email(?: address)?|email (?:address )?verif(?:ied|ication(?: required)?))$/i.test(need)) {
      result.emailVerified = true;
    } else if (need && !/^(?:none\b|no (?:separate )?account(?:$|[ (]| needed| required))/i.test(need)) {
      result.other.push(need);
    }
  }
  return result;
}

export function accountReady(channel, account = {}) {
  const { karma, ageDays, emailVerified, other } = parseNeeds(channel.account_needs);
  const missing = [];
  if (karma !== undefined && !(account.karma >= karma)) missing.push(`Use an account with at least ${karma} karma.`);
  if (ageDays !== undefined && !(account.ageDays >= ageDays)) missing.push(`Use an account that is at least ${ageDays} days old.`);
  if (emailVerified && account.emailVerified !== true) missing.push('Verify the email address on your account.');
  for (const need of other) missing.push(`Check by hand whether you meet this requirement (${need}).`);
  return { ready: missing.length === 0, missing };
}
