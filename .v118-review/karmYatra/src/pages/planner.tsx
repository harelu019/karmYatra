import { Redirect } from 'wouter';

export default function PlannerPage() {
  return <Redirect to="/tasks?view=grid" />;
}
