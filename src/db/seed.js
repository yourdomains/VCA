const config = require('../config/env');
const { db } = require('../db/database');
const { hashPassword } = require('../middleware/auth');

const DEFAULT_TEMPLATES = [
  {
    slug: 'school-holiday-announcement',
    title: 'School Holiday Announcement',
    category: 'Holiday',
    meta_template_name: 'vca_school_holiday',
    meta_language: 'en',
    body: `Dear Parents,

This is to inform you that tomorrow our school will remain closed due to [Reason].

School will reopen as per the regular schedule.

Thank you.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'examination-date-schedule',
    title: 'Examination Date & Schedule',
    category: 'Academics',
    meta_template_name: 'vca_exam_schedule',
    meta_language: 'en',
    body: `Dear {{parent_name}},

This is to inform you that the upcoming examination for {{student_name}} ({{class_name}}) will commence from [Start Date].

Please ensure regular attendance, timely revision, and arrival at school by [Reporting Time]. Detailed timetable is attached/available at the school office.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'fee-payment-reminder',
    title: 'Fee Payment Reminder',
    category: 'Accounts',
    meta_template_name: 'vca_fee_reminder',
    meta_language: 'en',
    body: `Dear {{parent_name}},

Greetings from Virat Children Academy.

This is a gentle reminder that the school fee installment for {{student_name}} ({{class_name}}) for [Term / Month] is due by [Due Date].

Kindly submit the fee at the school accounts counter during office hours. Please ignore if already paid.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'parent-teacher-meeting',
    title: 'Parent-Teacher Meeting',
    category: 'PTM',
    meta_template_name: 'vca_ptm_notice',
    meta_language: 'en',
    body: `Dear {{parent_name}},

You are cordially invited to attend the Parent-Teacher Meeting (PTM) for {{student_name}} ({{class_name}}) scheduled on [Date] from [Time Slot] at the school campus.

Your presence is valuable to discuss academic progress and overall development.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'school-reopening-announcement',
    title: 'School Reopening Announcement',
    category: 'Schedule',
    meta_template_name: 'vca_school_reopening',
    meta_language: 'en',
    body: `Dear Parents,

We are pleased to inform you that Virat Children Academy will reopen on [Reopening Date] after [Vacation / Break Name].

Regular classes will run from [Opening Time] to [Closing Time]. Please ensure students arrive in neat school uniform with required books.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'annual-function-invitation',
    title: 'Annual Function Invitation',
    category: 'Events',
    meta_template_name: 'vca_annual_function',
    meta_language: 'en',
    body: `Dear {{parent_name}},

We warmly invite you and your family to the Annual Function & Cultural Celebration at Virat Children Academy on [Event Date] at [Event Time] in the school campus.

Come celebrate the talent, confidence, and hard work of our students.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'result-declaration',
    title: 'Result Declaration',
    category: 'Academics',
    meta_template_name: 'vca_result_declaration',
    meta_language: 'en',
    body: `Dear {{parent_name}},

The examination result for {{student_name}} ({{class_name}}) will be declared on [Result Date] between [Time Window].

Parents are requested to collect the progress report card from the respective class teacher.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'emergency-school-closure',
    title: 'Emergency School Closure',
    category: 'Urgent',
    meta_template_name: 'vca_emergency_closure',
    meta_language: 'en',
    body: `URGENT NOTICE

Dear Parents,

Due to [Weather / Administrative / Emergency Reason], Virat Children Academy will remain closed on [Date].

Further updates regarding resumption of classes will be shared via official WhatsApp notice. Please keep students safe indoors.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'school-timing-changes',
    title: 'School Timing Changes',
    category: 'Schedule',
    meta_template_name: 'vca_timing_change',
    meta_language: 'en',
    body: `Dear Parents,

Please note that effective from [Effective Date], school timings will be revised to [New Start Time] – [New End Time] due to [Seasonal / Administrative Reason].

Transport and morning assembly schedules will follow the updated timings.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'general-school-announcements',
    title: 'General School Announcements',
    category: 'General',
    meta_template_name: 'vca_general_notice',
    meta_language: 'en',
    body: `Dear {{parent_name}},

Important update from Virat Children Academy for {{student_name}} ({{class_name}}):

[Enter your announcement details here]

For any queries, please contact the school office at +91 99830 72100.

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
  {
    slug: 'result-portal-announcement',
    title: 'Online Result Published Notification',
    category: 'Results',
    meta_template_name: 'vca_result_published',
    meta_language: 'en',
    body: `Dear {{parent_name}},

The examination results of Virat Children Academy for {{student_name}} ({{class_name}}) have been published.

Your child's marksheet is now available online.

Please visit our official website and select RESULTS to view and download the marksheet:
{{result_portal_url}}

Regards,
Virat Children Academy
Mandawara, Kuchaman City.`,
  },
];

async function seedDatabase() {
  const userCount = await db.countUsers();
  if (userCount === 0) {
    await db.createUser({
      username: config.adminBootstrap.username,
      full_name: config.adminBootstrap.fullName,
      role: 'super_admin',
      password_hash: hashPassword(config.adminBootstrap.password),
    });
    console.log(`[Seed] Created initial super_admin user: "${config.adminBootstrap.username}"`);
  }

  for (const tpl of DEFAULT_TEMPLATES) {
    const existing = await db.findTemplateBySlug(tpl.slug);
    if (!existing) {
      await db.upsertTemplate({ ...tpl, is_system: 1 });
    }
  }
  console.log('[Seed] Verified 10 ready-made school notice templates');
}

module.exports = { seedDatabase, DEFAULT_TEMPLATES };
