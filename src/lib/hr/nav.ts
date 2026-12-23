/** HR portal menus (0178): the employee's own pages and the HR pages. */
export type HrNavItem = { href: string; label: string; count?: number };

export const MY_ITEMS: HrNavItem[] = [
  { href: "/hr/me", label: "Home" },
  { href: "/hr/me/learning", label: "My learning" },
  { href: "/hr/me/leave", label: "Leave" },
  { href: "/hr/me/calendar", label: "Calendar" },
  { href: "/hr/me/profile", label: "My details" },
];
export const HR_ITEMS: HrNavItem[] = [
  { href: "/hr", label: "People" },
  { href: "/hr/org", label: "Org chart" },
  { href: "/hr/departments", label: "Departments" },
  { href: "/hr/timesheets", label: "Timesheets" },
  { href: "/hr/leave", label: "Leave requests" },
  { href: "/hr/courses", label: "Courses" },
  { href: "/hr/news", label: "News" },
  { href: "/hr/employees/new", label: "Onboard" },
];
