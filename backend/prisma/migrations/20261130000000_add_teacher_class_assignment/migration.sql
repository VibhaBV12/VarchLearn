-- Migration: 20261130000000_add_teacher_class_assignment
-- Phase 7F: Refined Normalized Teacher-to-Class-and-Subject Assignment System
-- Status: DRAFT / SCHEMA-SYNCHRONIZED (DO NOT APPLY TO PRIMARY DATABASE WITHOUT EXPLICIT ADMINISTRATIVE APPROVAL)

-- CreateEnum: TeacherStatus (Idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TeacherStatus') THEN
        CREATE TYPE "TeacherStatus" AS ENUM ('Active', 'Inactive');
    END IF;
END $$;

-- CreateTable: Teacher (No duplicate password hash; links with verified school staff identity)
CREATE TABLE IF NOT EXISTS "Teacher" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "staffNumber" TEXT NOT NULL,
    "status" "TeacherStatus" NOT NULL DEFAULT 'Active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Teacher_pkey" PRIMARY KEY ("id")
);

-- CreateTable: TeacherClassSubjectAssignment
CREATE TABLE IF NOT EXISTS "TeacherClassSubjectAssignment" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "classGroupId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "status" "TeacherStatus" NOT NULL DEFAULT 'Active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeacherClassSubjectAssignment_pkey" PRIMARY KEY ("id")
);

-- AlterTable: Activity (Add class scoping, student personalization, and teacher review audit columns)
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS "classGroupId" TEXT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS "createdForStudentId" TEXT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS "reviewedByTeacherId" TEXT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);

-- CreateIndex: Teacher Unique Constraints
CREATE UNIQUE INDEX IF NOT EXISTS "Teacher_email_key" ON "Teacher"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "Teacher_staffNumber_key" ON "Teacher"("staffNumber");

-- CreateIndex: Teacher Assignment Unique Compound Constraint
CREATE UNIQUE INDEX IF NOT EXISTS "TeacherClassSubjectAssignment_teacherId_classGroupId_subject_academicYear_key"
ON "TeacherClassSubjectAssignment"("teacherId", "classGroupId", "subject", "academicYear");

-- CreateIndex: Assignment Search Indexes
CREATE INDEX IF NOT EXISTS "TeacherClassSubjectAssignment_teacherId_idx" ON "TeacherClassSubjectAssignment"("teacherId");
CREATE INDEX IF NOT EXISTS "TeacherClassSubjectAssignment_classGroupId_subject_idx" ON "TeacherClassSubjectAssignment"("classGroupId", "subject");

-- AddForeignKey: TeacherClassSubjectAssignment -> Teacher
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeacherClassSubjectAssignment_teacherId_fkey') THEN
        ALTER TABLE "TeacherClassSubjectAssignment"
        ADD CONSTRAINT "TeacherClassSubjectAssignment_teacherId_fkey"
        FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey: TeacherClassSubjectAssignment -> ClassGroup
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeacherClassSubjectAssignment_classGroupId_fkey') THEN
        ALTER TABLE "TeacherClassSubjectAssignment"
        ADD CONSTRAINT "TeacherClassSubjectAssignment_classGroupId_fkey"
        FOREIGN KEY ("classGroupId") REFERENCES "ClassGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey: Activity -> ClassGroup
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Activity_classGroupId_fkey') THEN
        ALTER TABLE "Activity"
        ADD CONSTRAINT "Activity_classGroupId_fkey"
        FOREIGN KEY ("classGroupId") REFERENCES "ClassGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey: Activity -> Student
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Activity_createdForStudentId_fkey') THEN
        ALTER TABLE "Activity"
        ADD CONSTRAINT "Activity_createdForStudentId_fkey"
        FOREIGN KEY ("createdForStudentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey: Activity -> Teacher
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Activity_reviewedByTeacherId_fkey') THEN
        ALTER TABLE "Activity"
        ADD CONSTRAINT "Activity_reviewedByTeacherId_fkey"
        FOREIGN KEY ("reviewedByTeacherId") REFERENCES "Teacher"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
