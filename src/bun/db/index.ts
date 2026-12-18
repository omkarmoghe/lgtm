import { AppDatabase } from "./database";
import { migrations } from "./migrations";

export function openAppDatabase(userDataDirectory: string): AppDatabase {
  return new AppDatabase(userDataDirectory, migrations);
}
