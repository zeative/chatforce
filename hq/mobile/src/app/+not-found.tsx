import { Redirect } from 'expo-router';

// A link to a page this version doesn't have opens the app all the same.
export default function NotFound() {
  return <Redirect href="/" />;
}
