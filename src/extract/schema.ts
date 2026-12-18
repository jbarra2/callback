// The shape the extraction call must return (PLAN section 4.2). zod checks the
// reply, and the same schema becomes the JSON schema sent with the request
// (structured outputs), so the two can never disagree.
//
// Every value comes with the exact quote it was taken from; code checks each
// quote against the posting later. Every field is a list, and one the posting
// doesn't state is an empty list. Every object is strict: a reply with a key the
// schema doesn't name is rejected, not trimmed.
//
// The API compiles the schema into a grammar and refuses one that gets too
// large. "This or null" fields cost the most, so there are none: a field with a
// single value is a list of at most one (atMostOne). Shapes used more than once
// are made once and shared, so they are sent once.

import { z } from 'zod';

const Quote = z
  .string()
  .describe(
    'The exact words from the posting this value was taken from, copied character for character: same spelling, letter case and punctuation. One unbroken piece of the posting, never parts joined together. Keep it short: the smallest phrase or sentence that shows the value.',
  );

/** `{ value, quote }`: one value and the words of the posting it came from. */
function quoted<T extends z.ZodType>(value: T) {
  return z.strictObject({ value, quote: Quote });
}

/** A single value the posting may not state: a list of one, or empty. */
function atMostOne<T extends z.ZodType>(item: T) {
  return z.array(item).max(1);
}

export const WorkMode = z.enum(['on_site', 'hybrid', 'remote']);
export const EmploymentType = z.enum(['full_time', 'part_time', 'contract', 'internship', 'temporary']);
export const LevelSignal = z.enum([
  'new_grad',
  'entry_level',
  'junior',
  'mid_level',
  'senior',
  'staff_or_above',
  'internship',
]);
export const RequirementKind = z.enum(['required', 'preferred']);
export const RequirementCategory = z.enum([
  'skill',
  'years_of_experience',
  'education',
  'eligibility',
  'other',
]);
export const PayPeriod = z.enum(['hour', 'day', 'week', 'month', 'year']);

const QuotedText = quoted(z.string());
const QuotedDate = quoted(z.iso.date().describe('A calendar date, YYYY-MM-DD.'));

export const Requirement = z.strictObject({
  quote: Quote.describe(
    'The requirement as the posting words it, copied character for character, as one unbroken piece. One requirement per entry: when two share a sentence, give both the same full sentence.',
  ),
  kind: RequirementKind.describe(
    "'preferred' when the posting marks it as preferred, a plus, nice to have, a bonus or similar; otherwise 'required'.",
  ),
  category: RequirementCategory.describe(
    "'skill' for a technology, tool, language or practice; 'years_of_experience'; 'education' for a degree or field of study; 'eligibility' for work authorization, sponsorship, clearance, location or travel; 'other' for anything else.",
  ),
  termGroups: z
    .array(z.array(z.string()).min(1))
    .describe(
      "The technical terms this requirement names, each spelled as the requirement spells it, grouped by alternatives: any one term meets its group. 'AWS, GCP or Azure' is one group of three terms. 'Python and PostgreSQL' is two groups of one term each. Empty when it names no technical term.",
    ),
});
export type Requirement = z.infer<typeof Requirement>;

const Amount = z.number().nonnegative();

export const Pay = z.strictObject({
  min: atMostOne(Amount).describe('The lowest amount stated, as a plain number. Empty when only an upper limit is stated.'),
  max: atMostOne(Amount).describe('The highest amount stated, as a plain number. Empty when only a lower limit is stated.'),
  currency: atMostOne(z.string().regex(/^[A-Z]{3}$/)).describe(
    'The ISO 4217 code of the currency the posting shows, three capital letters: USD for a $ amount in a US job. Empty when it is unclear.',
  ),
  period: atMostOne(PayPeriod).describe('What the amount is paid per, only when the posting states it.'),
  quote: Quote,
});

export const Extraction = z.strictObject({
  company: atMostOne(QuotedText).describe('The hiring company.'),
  roleTitle: atMostOne(QuotedText).describe('The job title as posted.'),
  locations: z
    .array(QuotedText)
    .describe('Each location the role is offered in, as the posting words it. Never add a state, region or country it leaves out.'),
  workMode: atMostOne(quoted(WorkMode)).describe(
    'On-site, hybrid or remote, only as the posting states it for this role.',
  ),
  employmentType: atMostOne(quoted(EmploymentType)).describe("Full-time, part-time and so on, only when stated. An internship is 'internship', even when it is also full-time."),
  levelSignals: z
    .array(quoted(LevelSignal))
    .describe('The level of this role, as the posting states it, such as "new grad", "entry level" or "Senior". Never the level of teammates, or of past experience it asks for.'),
  stackTerms: z
    .array(QuotedText)
    .describe(
      'Each technology, language, framework, database, cloud or tool the posting names anywhere, once each, spelled as the posting spells it.',
    ),
  requirements: z
    .array(Requirement)
    .describe('Every qualification the posting lists, required or preferred, in the order it lists them.'),
  pay: atMostOne(Pay).describe('The pay range or rate, only when the posting states one.'),
  deadline: atMostOne(QuotedDate).describe(
    'The last day to apply, only when the posting states one. Never a start date or the date posted.',
  ),
  datePosted: atMostOne(QuotedDate).describe('The date the posting was published, only when it states one.'),
  requisitionId: atMostOne(QuotedText).describe('The requisition or job ID, only when stated.'),
  applyUrl: atMostOne(QuotedText).describe('The URL to apply at, only when the posting text contains one.'),
});
export type Extraction = z.infer<typeof Extraction>;
