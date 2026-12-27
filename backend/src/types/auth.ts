export type UserRole = 'student' | 'admin' | 'teacher';

export interface AuthPayload {
  userId: string;
  role: UserRole;
  usernameOrEmail: string;
  classId?: string;
  staffNumber?: string;
}
