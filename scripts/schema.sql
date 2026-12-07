-- DMI College Hostel Management PWA — MySQL Database Schema
CREATE DATABASE IF NOT EXISTS hostel_management
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE hostel_management;

-- 1. Users Table (Authentication Base)
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  password VARCHAR(255) NOT NULL,
  role ENUM('student', 'warden', 'staff', 'hod', 'correspondent') NOT NULL,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(25),
  avatar_url TEXT,
  must_change_password BOOLEAN DEFAULT FALSE,
  status ENUM('Active', 'Password change pending', 'Disabled') DEFAULT 'Active',
  account_status ENUM('PENDING_WARDEN', 'PENDING', 'APPROVED', 'REJECTED') DEFAULT 'PENDING_WARDEN',
  disable_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Staff Profiles Table
CREATE TABLE IF NOT EXISTS staff_profiles (
  user_id VARCHAR(64) PRIMARY KEY,
  department VARCHAR(20) NOT NULL,
  designation VARCHAR(100) NOT NULL,
  assigned_years JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. Students Table
CREATE TABLE IF NOT EXISTS students (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(30) UNIQUE NOT NULL,
  reg_no VARCHAR(30) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  department VARCHAR(20) NOT NULL,
  programme VARCHAR(30) NULL,
  section VARCHAR(50) NULL,
  year INT NOT NULL,
  batch VARCHAR(20) NULL,
  phone VARCHAR(20) NULL,
  floor VARCHAR(10) NULL,
  room_number VARCHAR(10) NULL,
  room_verified BOOLEAN DEFAULT FALSE,
  guardian_name VARCHAR(100),
  guardian_phone VARCHAR(25),
  guardian_relation VARCHAR(50),
  father_name VARCHAR(100),
  father_phone VARCHAR(25),
  mother_name VARCHAR(100),
  mother_phone VARCHAR(25),
  home_address TEXT,
  blood_group VARCHAR(10),
  dob VARCHAR(20),
  photo_url TEXT,
  profile_completed BOOLEAN DEFAULT FALSE,
  allocation_status ENUM('waiting_for_warden', 'accepted', 'rejected') DEFAULT 'waiting_for_warden',
  account_status ENUM('PENDING_WARDEN', 'PENDING', 'APPROVED', 'REJECTED') DEFAULT 'PENDING_WARDEN',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. Outpasses Table
CREATE TABLE IF NOT EXISTS outpasses (
  id VARCHAR(64) PRIMARY KEY,
  pass_number VARCHAR(64) UNIQUE NOT NULL,
  student_id VARCHAR(64) NOT NULL,
  type ENUM('Local Pass', 'Home Pass') NOT NULL,
  destination VARCHAR(255) NOT NULL,
  reason TEXT NOT NULL,
  departure_time DATETIME NOT NULL,
  expected_return_time DATETIME NOT NULL,
  actual_exit_time DATETIME NULL,
  actual_return_time DATETIME NULL,
  status ENUM('pending', 'recommended', 'approved', 'gate_pass_issued', 'out', 'returned', 'overdue', 'rejected', 'cancelled') DEFAULT 'pending',
  is_late BOOLEAN DEFAULT FALSE,
  late_minutes INT DEFAULT 0,
  emergency BOOLEAN DEFAULT FALSE,
  guardian_consent BOOLEAN DEFAULT TRUE,
  guardian_phone VARCHAR(25),
  warden_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 6. Pass Timeline
CREATE TABLE IF NOT EXISTS pass_timeline (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pass_id VARCHAR(64) NOT NULL,
  status VARCHAR(40) NOT NULL,
  label VARCHAR(100) NOT NULL,
  actor VARCHAR(100) NOT NULL,
  note TEXT,
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pass_id) REFERENCES outpasses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 7. Security Logs
CREATE TABLE IF NOT EXISTS security_logs (
  id VARCHAR(64) PRIMARY KEY,
  pass_id VARCHAR(64) NOT NULL,
  student_id VARCHAR(64) NOT NULL,
  action ENUM('EXIT', 'ENTRY') NOT NULL,
  gate_id VARCHAR(20) DEFAULT 'MAIN',
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  verified_by VARCHAR(100) NOT NULL,
  is_manual BOOLEAN DEFAULT FALSE,
  is_late BOOLEAN DEFAULT FALSE,
  late_minutes INT DEFAULT 0,
  notes TEXT
) ENGINE=InnoDB;

-- 8. Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(50) DEFAULT 'info',
  is_read BOOLEAN DEFAULT FALSE,
  pass_id VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 9. Letters (Optional Feature-Flagged)
CREATE TABLE IF NOT EXISTS letters (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(255) NOT NULL,
  reason TEXT NOT NULL,
  status ENUM('submitted', 'approved', 'declined', 'withdrawn', 'expired') DEFAULT 'submitted',
  attachment_url TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 10. Student Photos (Permanent Compressed BLOB Storage)
CREATE TABLE IF NOT EXISTS student_photos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL UNIQUE,
  user_id VARCHAR(64) NULL,
  photo_data MEDIUMBLOB NOT NULL,
  mime_type VARCHAR(50) NOT NULL DEFAULT 'image/jpeg',
  file_name VARCHAR(255) NULL,
  file_size INT NOT NULL,
  width INT DEFAULT 400,
  height INT DEFAULT 400,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_student_photos_student (student_id),
  INDEX idx_student_photos_user (user_id)
) ENGINE=InnoDB;

-- 11. Student Allocation Decisions
CREATE TABLE IF NOT EXISTS allocation_decisions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  warden_id VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  decision ENUM('accepted', 'rejected') NOT NULL,
  rejection_reason TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  decided_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_alloc_student (student_id),
  INDEX idx_alloc_warden (warden_id),
  INDEX idx_alloc_decided_at (decided_at)
) ENGINE=InnoDB;

-- 12. Student Registration Approvals
CREATE TABLE IF NOT EXISTS student_registration_approvals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL,
  warden_id VARCHAR(64) NOT NULL,
  decision ENUM('APPROVED', 'REJECTED') NOT NULL,
  reason TEXT NULL,
  decided_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_student_reg (student_id),
  INDEX idx_warden_reg (warden_id),
  INDEX idx_decided_reg (decided_at)
) ENGINE=InnoDB;

-- 13. Gate Dynamic Tokens Table
CREATE TABLE IF NOT EXISTS gate_tokens (
  id VARCHAR(64) PRIMARY KEY,
  gate_id VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  token_string VARCHAR(255) NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  nonce VARCHAR(32) NOT NULL UNIQUE,
  issued_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  status ENUM('ACTIVE', 'EXPIRED', 'REVOKED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_gate_active (gate_id, status, expires_at),
  INDEX idx_expires_at (expires_at)
) ENGINE=InnoDB;

-- 14. Web Push Notification Subscriptions (Supports multiple devices per user)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  student_id VARCHAR(64) NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'student',
  endpoint TEXT NOT NULL,
  endpoint_hash CHAR(64) NOT NULL,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  user_agent VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_notified_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_push_endpoint_hash (endpoint_hash),
  INDEX idx_push_user_id (user_id),
  INDEX idx_push_student_id (student_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
