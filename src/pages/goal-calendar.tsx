import { Redirect } from 'wouter';

export default function GoalCalendarRoute() {
  return <Redirect to="/goals?tab=calendar" replace />;
}
