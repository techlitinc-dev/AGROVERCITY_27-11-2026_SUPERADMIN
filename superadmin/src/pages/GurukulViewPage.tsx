import ModuleViewPage, { type ModuleViewConfig } from './ModuleViewPage';
import { gurukulApi } from '../lib/api';

export const GURUKUL_VIEWS: Record<string, ModuleViewConfig> = {
  'academic-studio': {
    title: 'Academic Studio',
    description: 'Studio content published by instructors — videos and articles with engagement.',
    kpis: [
      { key: 'published', label: 'Published' },
      { key: 'drafts', label: 'Drafts' },
      { key: 'views30d', label: 'Views (30d)' },
      { key: 'avgRating', label: 'Avg rating' },
    ],
    columns: [
      { key: 'title', label: 'Item', kind: 'text' },
      { key: 'itemType', label: 'Type', kind: 'badge' },
      { key: 'instructor', label: 'Instructor', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'views', label: 'Views', kind: 'num' },
      { key: 'rating', label: 'Rating', kind: 'num' },
      { key: 'publishedAt', label: 'Published', kind: 'date' },
    ],
    dynamicFilterOptions: { category: 'categoryOptions' },
    filters: [
      { param: 'type', label: 'Type', options: [{ value: 'video', label: 'Video' }, { value: 'article', label: 'Article' }] },
      { param: 'category', label: 'Category', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'views', label: 'Views', type: 'amount', field: 'views', options: [] },
      { param: 'rating', label: 'Rating', type: 'amount', field: 'rating', options: [] },
    ],
  },
  'batches-questions': {
    title: 'Batches & Questions',
    description: 'Course batches and student questions — answer or remove questions (audited).',
    opsFeature: 'gurukul_questions',
    kpis: [
      { key: 'activeBatches', label: 'Active batches' },
      { key: 'totalStudents', label: 'Total students' },
      { key: 'openQuestions', label: 'Open questions' },
      { key: 'avgResponseHours', label: 'Avg response (hrs)' },
    ],
    columns: [
      { key: 'name', label: 'Batch', kind: 'text' },
      { key: 'courseId', label: 'Course', kind: 'text' },
      { key: 'instructorId', label: 'Instructor', kind: 'text' },
      { key: 'studentsCount', label: 'Students', kind: 'num' },
      { key: 'startDate', label: 'Start', kind: 'date' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    filters: [
      { param: 'status', label: 'Batch status', options: [{ value: 'active', label: 'Active' }, { value: 'upcoming', label: 'Upcoming' }, { value: 'completed', label: 'Completed' }] },
      { param: 'answered', label: 'Questions', options: [{ value: 'false', label: 'Open' }, { value: 'true', label: 'Answered' }] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
    ],
    tabs: [
      {
        key: 'batches',
        label: 'Batches',
        columns: [
          { key: 'name', label: 'Batch', kind: 'text' },
          { key: 'courseId', label: 'Course', kind: 'text' },
          { key: 'instructorId', label: 'Instructor', kind: 'text' },
          { key: 'studentsCount', label: 'Students', kind: 'num' },
          { key: 'startDate', label: 'Start', kind: 'date' },
          { key: 'status', label: 'Status', kind: 'badge' },
        ],
      },
      {
        key: 'questions',
        label: 'Questions',
        columns: [
          { key: 'createdAt', label: 'Asked', kind: 'date' },
          { key: 'studentId', label: 'Student', kind: 'text' },
          { key: 'courseId', label: 'Course', kind: 'text' },
          { key: 'questionText', label: 'Question', kind: 'text' },
          { key: 'answered', label: 'Answered', kind: 'badge' },
        ],
      },
    ],
  },
  'course-builder': {
    title: 'Course Builder',
    description: 'Courses — add, edit, approve/reject, suspend and delete (reasons mandatory, audited). Click a course to see its full details, enrolled users and certificate state.',
    opsFeature: 'gurukul_courses',
    courseDetail: true,
    kpis: [
      { key: 'total', label: 'Courses total' },
      { key: 'published', label: 'Published' },
      { key: 'pendingApproval', label: 'Pending approval' },
      { key: 'draft', label: 'Draft' },
    ],
    columns: [
      { key: 'title', label: 'Course', kind: 'text' },
      { key: 'instructorId', label: 'Instructor', kind: 'text' },
      { key: 'category', label: 'Category', kind: 'badge' },
      { key: 'priceRupees', label: 'Price', kind: 'money' },
      { key: 'enrollments', label: 'Enrollments', kind: 'num' },
      { key: 'status', label: 'Status', kind: 'badge' },
    ],
    dynamicFilterOptions: { category: 'categoryOptions' },
    filters: [
      { param: 'status', label: 'Status', options: [{ value: 'published', label: 'Published' }, { value: 'pending', label: 'Pending approval' }, { value: 'draft', label: 'Draft' }, { value: 'suspended', label: 'Suspended' }] },
      { param: 'category', label: 'Category', options: [] },
      { param: 'date_from', label: 'From date', type: 'date', options: [] },
      { param: 'date_to', label: 'To date', type: 'date', options: [] },
      { param: 'price', label: 'Price (₹)', type: 'amount', field: 'priceRupees', options: [] },
      { param: 'enrollments', label: 'Enrollments', type: 'amount', field: 'enrollments', options: [] },
    ],
  },
};

export default function GurukulViewPage() {
  return (
    <ModuleViewPage
      personaLabel="Gurukul Instructor"
      basePath="/personas/gurukul-instructor"
      views={GURUKUL_VIEWS}
      fetcher={gurukulApi.view}
    />
  );
}
