/**
 * Batch 84: a snapshot of the repo's firestore.rules, bundled so the TOS
 * console's rules card can publish exactly what the repo holds. Regenerate
 * this file whenever firestore.rules changes.
 */
export const firestoreRulesText = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // -------------------------------------------------------------------------
    // GLOBAL HELPERS
    // -------------------------------------------------------------------------
    function isSignedIn() { return request.auth != null; }
    function isVerified() { return isSignedIn(); } // Relaxed verification for testing/bootstrap
    function isValidId(id) { return id is string && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$'); }
    function incoming() { return request.resource.data; }
    function existing() { return resource.data; }
    
    // Admin check: signed-in user whose UID exists in the 'admins' collection.
    // Admin access comes only from admins records; no hardcoded emails.
    function isAdmin() { 
      return isSignedIn() && exists(/databases/$(database)/documents/admins/$(request.auth.uid));
    }

    function isTutor() { 
      return isSignedIn() && exists(/databases/$(database)/documents/tutors/$(request.auth.uid));
    }

    // Centre isolation (Prompt G2). The centre an admins record belongs to
    // comes from centreId on the admins document. A record with no centre
    // acts for no centre (fail closed): scripts/backfill-tenant.ts stamps
    // centreId on every admins record. Platform staff (the \`tos\` claim) act
    // across centres. Every tenant record carries centreId, and a record
    // without one is out of reach of every centre admin until it is tagged.
    function adminCentreId() {
      return get(/databases/$(database)/documents/admins/$(request.auth.uid)).data.get('centreId', '');
    }

    function isAdminOfCentre(centreId) {
      return isAdmin() && (isTos() || (adminCentreId() != '' && adminCentreId() == centreId));
    }

    // A tutor's own centre comes from centreId on their tutors record.
    function isTutorOfCentre(centreId) {
      return isTutor()
          && centreId != ''
          && get(/databases/$(database)/documents/tutors/$(request.auth.uid)).data.get('centreId', '') == centreId;
    }

    // Whether a tutors document exists under this id (JIT migration checks).
    function tutorDocExists(id) {
      return exists(/databases/$(database)/documents/tutors/$(id));
    }

    // No write may move a record into or out of a centre.
    function centreTagUnchanged() {
      return incoming().get('centreId', existing().get('centreId', '')) == existing().get('centreId', '');
    }

    // Platform staff (Tutorial OS) carry the \`tos\` claim, granted only by
    // scripts/grant-tos.ts. Writes stay server-only; staff get read access to
    // the platform's own configuration and plan documents.
    function isTos() {
      return isSignedIn() && request.auth.token.get('tos', false) == true;
    }

    // Default Deny Catch-all
    match /{document=**} {
      allow read, write: if false;
    }

    // -------------------------------------------------------------------------
    // SETTINGS
    // -------------------------------------------------------------------------
    function isValidSettings(data, id) {
      return (id == 'global' && data.centreName is string && data.centreName.size() <= 200
             && data.email is string && data.email.size() <= 200)
          || (id == 'attendance' && data.resumptionTime is string && data.closingTime is string);
    }

    match /settings/{settingId} {
      allow read: if true; // Publicly accessible for website
      // Legacy global settings: the app writes per-centre settings under
      // centreSettings, so no browser code writes here. Any-admin write let one
      // centre's admin edit what every visitor sees; only the server may now.
      allow write: if false;
    }

    // -------------------------------------------------------------------------
    // CENTRE SETTINGS (per centre: {centreId}__global | {centreId}__attendance | {centreId}__cms)
    // The part of the document id before '__' is the centre id. Members are read
    // from the m claim (centreId -> role), set by the app's session sync.
    // NOTE: assumes centre ids never contain '__' (they are centre-<slug>).
    // -------------------------------------------------------------------------
    match /centreSettings/{settingId} {
      function memberCentreRole(id) {
        return request.auth.token.get('m', {}).get(id.split('__')[0], '');
      }
      function isCentreSettingId(id) {
        return id is string && id.matches('^[a-zA-Z0-9_\\\\-]+__(global|attendance|cms)$');
      }
      allow read: if isSignedIn()
          && isCentreSettingId(settingId)
          && memberCentreRole(settingId) != '';
      allow write: if isSignedIn()
          && isCentreSettingId(settingId)
          && memberCentreRole(settingId) in ['own', 'adm'];
    }

    // -------------------------------------------------------------------------
    // ADMINS
    // -------------------------------------------------------------------------
    // Batch 83: staff roles. The caller's admins record carries the role;
    // these read it the same way the server does, so data-layer enforcement
    // matches the section list the server hands the portal
    // (src/lib/roleAccess.ts). Only evaluate after isAdmin() proved the
    // record exists, because get() throws on a missing document.
    function adminRole() {
      return get(/databases/$(database)/documents/admins/$(request.auth.uid)).data.get('role', '');
    }
    function isSuperAdmin() {
      return adminRole() in ['Super Admin', 'Super Administrator'];
    }

    match /admins/{adminId} {
      // Only admins of the same centre may read the staff list or write staff
      // records (platform staff act across centres).
      // A signed-in user can still read their own record (by uid or by an
      // email-filtered lookup), which the login flow needs.
      //
      // Centre isolation (G2 follow-up): every centre check reads centreId from
      // THIS collection, so it must not be writable across centres. Otherwise
      // an admin of centre A could set their own record's centreId to centre B
      // and instantly pass every other centre rule for B. An admin can read,
      // create, change and remove admin records only inside their own centre,
      // and no write may move a record into or out of a centre.
      // Batch 83 role enforcement: the staff list is only readable by the
      // centre's Super Admin (owner) and Finance Admin (payroll needs it),
      // plus a signed-in user's own record (by uid or by an email-filtered
      // lookup, which the login flow needs). Platform staff act across
      // centres. Writes stay Super-Admin-only; a staff member may still edit
      // their OWN record, where the role and centre may not change.
      allow read: if isTos()
          || (isAdminOfCentre(resource.data.get('centreId', '')) && adminRole() in ['Super Admin', 'Super Administrator', 'Finance Admin', 'Accountant'])
          || (isSignedIn() && request.auth.uid == adminId)
          || (isSignedIn() && resource.data.email == request.auth.token.email);
      allow create: if isTos() || (isAdminOfCentre(incoming().get('centreId', '')) && isSuperAdmin());
      allow update: if isTos()
          || (isAdminOfCentre(existing().get('centreId', '')) && isSuperAdmin() && centreTagUnchanged())
          || (isSignedIn() && request.auth.uid == adminId
              && centreTagUnchanged()
              && incoming().get('role', '') == existing().get('role', '')
              && incoming().get('centreId', '') == existing().get('centreId', ''));
      allow delete: if isTos() || (isAdminOfCentre(existing().get('centreId', '')) && isSuperAdmin());
    }

    // -------------------------------------------------------------------------
    // STUDENTS
    // -------------------------------------------------------------------------
    function isValidStudent(data) {
      return data.name is string && data.name.size() <= 100
          && data.regNumber is string && data.regNumber.size() <= 50
          && data.status in ['Active', 'Idle', 'Suspended', 'Completed']
          && data.totalFee is number && data.totalFee >= 0
          && data.paidAmount is number && data.paidAmount >= 0
          // A referenced programme must actually exist, so a fake id cannot be
          // attached to a student record.
          && (!('programmeId' in data)
              || (data.programmeId is string && isValidId(data.programmeId)
                  && exists(/databases/$(database)/documents/programmes/$(data.programmeId))));
    }

    // Validation for students self-registering
    function isValidStudentSelf(data) {
      return data.name is string && data.name.size() <= 100
          && data.uid == request.auth.uid
          && data.status == 'Active'
          && data.regNumber is string
          && data.email == request.auth.token.email
          // Onboarding fields don't include totalFee/paidAmount
          && !('totalFee' in data)
          && !('paidAmount' in data);
    }

    match /students/{studentId} {
      // A student's own edits may never change their uid, registration number,
      // status, fee configuration or payment status. paidAmount and
      // outstandingBalance are locked too: fees move only through the server
      // payment route (/api/centre/students/payment), which computes and
      // writes them with the admin SDK after a transaction.
      function studentSelfFieldsUnchanged() {
        return incoming().get('uid', existing().get('uid', '')) == existing().get('uid', '')
            && incoming().get('regNumber', existing().get('regNumber', '')) == existing().get('regNumber', '')
            && incoming().get('status', existing().get('status', '')) == existing().get('status', '')
            && incoming().get('totalFee', existing().get('totalFee', 0)) == existing().get('totalFee', 0)
            && incoming().get('paymentStatus', existing().get('paymentStatus', '')) == existing().get('paymentStatus', '')
            && incoming().get('paidAmount', existing().get('paidAmount', 0)) == existing().get('paidAmount', 0)
            && incoming().get('outstandingBalance', existing().get('outstandingBalance', 0)) == existing().get('outstandingBalance', 0)
            && (incoming().get('email', existing().get('email', '')) == existing().get('email', '')
                || incoming().get('email', '') == request.auth.token.email);
      }
      // Centre isolation: an admin of one centre cannot read or change
      // another centre's student record from the browser, fee fields
      // included. The server payment routes keep their own centre checks.
      function adminCentreOwnsStudent(data) {
        return isAdminOfCentre(data.get('centreId', ''));
      }
      // A student creating their own record starts with a clean slate: no fee
      // set, nothing paid, and no payment status other than Pending. (Every
      // registration flow writes zero fees; fees are set by the centre.)
      function selfCreateFeesClean() {
        return incoming().get('totalFee', 0) == 0
            && incoming().get('paidAmount', 0) == 0
            && incoming().get('outstandingBalance', 0) == 0
            && incoming().get('paymentStatus', 'Pending') == 'Pending';
      }
      allow get: if isVerified() && (request.auth.uid == studentId || resource.data.uid == request.auth.uid || adminCentreOwnsStudent(resource.data));
      allow list: if adminCentreOwnsStudent(resource.data) || (isVerified() && resource.data.uid == request.auth.uid);
      allow create: if (isAdmin() && adminCentreOwnsStudent(incoming()) && isValidStudent(incoming()) && isValidId(studentId))
                    || (isVerified() && request.auth.uid == studentId
                        && incoming().uid == request.auth.uid
                        && selfCreateFeesClean()
                        // A future or junk timestamp cannot be planted.
                        && (!('createdAt' in incoming())
                            || (incoming().createdAt is number && incoming().createdAt <= request.time.toMillis())));
      allow update: if (isAdmin() && adminCentreOwnsStudent(existing()) && centreTagUnchanged())
                    || (isVerified() && resource.data.uid == request.auth.uid && studentSelfFieldsUnchanged());
      allow delete: if adminCentreOwnsStudent(existing());
    }

    // -------------------------------------------------------------------------
    // ADMISSIONS
    // -------------------------------------------------------------------------
    function isValidAdmission(data) {
      return data.applicantName is string && data.applicantName.size() <= 100
          && data.status in ['Pending', 'Approved', 'Rejected'];
    }

    match /admissions/{admissionId} {
      allow read: if isAdminOfCentre(resource.data.get('centreId', ''))
                  || (isVerified() && resource.data.email == request.auth.token.email);
      // Visitors may submit an application, but only as Pending; only admins
      // can create pre-decided records, and only inside their own centre.
      allow create: if (isValidAdmission(incoming()) && incoming().status == 'Pending')
                    || (isAdmin() && isAdminOfCentre(incoming().get('centreId', '')) && isValidAdmission(incoming()));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged() && isValidAdmission(incoming());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // TUTORS
    // -------------------------------------------------------------------------
    match /tutors/{tutorId} {
      // A tutor may update their own profile, but the only self-service status
      // change is the first-login acceptance (status -> Active together with
      // hasChangedPassword). After that, status is staff-managed only.
      function tutorSelfWriteAllowed() {
        return incoming().get('uid', existing().get('uid', '')) == existing().get('uid', '')
            && incoming().get('email', existing().get('email', '')) == existing().get('email', '')
            && incoming().get('centreId', existing().get('centreId', '')) == existing().get('centreId', '')
            && (incoming().get('status', existing().get('status', '')) == existing().get('status', '')
                || (incoming().get('hasChangedPassword', existing().get('hasChangedPassword', false)) == true
                    && incoming().get('status', '') == 'Active'
                    && existing().get('hasChangedPassword', false) != true));
      }
      allow read: if isVerified();
      allow create: if isAdminOfCentre(incoming().get('centreId', ''))
                    || (isSignedIn() && request.auth.uid == tutorId && tutorSelfWriteAllowed());
      allow update: if (isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged())
                    || (isSignedIn() && request.auth.uid == tutorId && tutorSelfWriteAllowed());
      // JIT migration (AuthPortal): a verified user may delete their own legacy
      // duplicate, a tutors document carrying their email under a different id.
      allow delete: if isAdminOfCentre(existing().get('centreId', ''))
                    || (isSignedIn()
                        && request.auth.uid != tutorId
                        && request.auth.token.get('email_verified', false) == true
                        && request.auth.token.email == existing().get('email', ''));
    }

    // -------------------------------------------------------------------------
    // PROGRAMMES
    // -------------------------------------------------------------------------
    match /programmes/{programmeId} {
      allow read: if true;
      // Fees live here and feed every student's totalFee, so writes are the sensitive part.
      // Centre isolation: only an admin of the record's own centre may write it,
      // and no write may move a record between centres.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged();
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // PAYMENTS
    // -------------------------------------------------------------------------
    function isValidPayment(data) {
      return data.studentId is string
          && data.studentName is string && data.studentName.size() <= 150
          && data.amountPaid is number && data.amountPaid >= 0
          && data.status in ['Paid', 'Partial', 'Pending'];
    }

    match /payments/{paymentId} {
      // A payment record touches the caller's own student record when the
      // payment's studentId is the caller's uid, or it points at a student
      // record whose uid matches the caller.
      function paymentTouchesOwnRecord(data) {
        return isValidId(data.studentId)
            && (data.studentId == request.auth.uid
                || (exists(/databases/$(database)/documents/students/$(data.studentId))
                    && get(/databases/$(database)/documents/students/$(data.studentId)).data.get('uid', '') == request.auth.uid));
      }
      // Read: admins only, plus the student the payment belongs to. A centre's
      // students can never list another centre's, or another student's, fees.
      allow read: if isVerified() && (isAdminOfCentre(resource.data.get('centreId', '')) || paymentTouchesOwnRecord(resource.data));
      // No client may write a payment record, admins included. Student claims
      // ('Pending') and admin-recorded payments are both created by the server
      // payment routes, and confirmations/rejections by the confirm route, all
      // with the admin SDK inside a transaction that also updates the student's
      // balance. A client write could never keep the two in step.
      allow create, update, delete: if false;
    }
    
    // -------------------------------------------------------------------------
    // BRANCHES
    // -------------------------------------------------------------------------
    function isValidBranch(data) {
      return data.name is string && data.name.size() <= 200
          && data.state is string && data.state.size() <= 100;
    }

    match /branches/{branchId} {
      allow read: if true;
      allow create: if isAdminOfCentre(incoming().get('centreId', '')) && isValidBranch(incoming());
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged() && isValidBranch(incoming());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // ATTENDANCE LOGS
    // -------------------------------------------------------------------------
    function isValidAttendanceLog(data) {
      return data.studentId is string && isValidId(data.studentId)
          && data.date is string && data.date.size() <= 20
          && data.status in ['Present', 'Late', 'Absent', 'No clock out'];
    }

    match /attendance_logs/{logId} {
      allow get: if isVerified() && (resource.data.studentId == request.auth.uid || isAdminOfCentre(resource.data.get('centreId', '')));
      allow list: if isAdminOfCentre(resource.data.get('centreId', '')) || (isVerified() && resource.data.studentId == request.auth.uid);
      allow create, update: if isVerified()
          && (incoming().studentId == request.auth.uid
              || (isAdmin() && isAdminOfCentre(incoming().get('centreId', ''))))
          && isValidAttendanceLog(incoming());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // ANNOUNCEMENTS
    // -------------------------------------------------------------------------
    match /announcements/{announcementId} {
      allow read: if true;
      // Centre isolation: only an admin of the record's own centre may write it,
      // and no write may move a record between centres.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged();
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // SUBJECTS
    // -------------------------------------------------------------------------
    match /subjects/{subjectId} {
      allow read: if true;
      // Centre isolation: only an admin of the record's own centre may write it,
      // and no write may move a record between centres.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged();
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // CLASSROOMS
    // -------------------------------------------------------------------------
    match /classrooms/{classroomId} {
      allow read: if true;
      // Centre isolation: only an admin of the record's own centre may write it,
      // and no write may move a record between centres.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged();
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // TIMETABLE
    // -------------------------------------------------------------------------
    match /timetable/{slotId} {
      allow read: if true;
      // Slots are created by centre admins. A tutor may still update or remove a
      // slot assigned to them, but never move it to another centre. A tutor of
      // the slot's centre may also re-point a slot whose tutorId belongs to no
      // live tutor (an orphaned legacy id) to themselves; that is the JIT
      // migration in AuthPortal, and it can never take over a live tutor's slot.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if ((isAdminOfCentre(existing().get('centreId', ''))
                          || (isVerified() && existing().get('tutorId', '') == request.auth.uid)
                          || (isTutorOfCentre(existing().get('centreId', ''))
                              && existing().get('tutorId', '') != ''
                              && incoming().get('tutorId', '') == request.auth.uid
                              && !tutorDocExists(existing().get('tutorId', ''))))
                         && centreTagUnchanged());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''))
                       || (isVerified() && existing().get('tutorId', '') == request.auth.uid);
    }

    // -------------------------------------------------------------------------
    // RESULTS
    // -------------------------------------------------------------------------
    function isValidResult(data) {
      return data.studentId is string
          && data.studentName is string && data.studentName.size() <= 150
          && data.examTitle is string && data.examTitle.size() <= 300
          && data.totalScore is number
          && data.averagePercent is number
          && data.averagePercent >= 0 && data.averagePercent <= 100
          && data.scores is list;
    }

    match /results/{resultId} {
      allow get: if isVerified() && (resource.data.studentId == request.auth.uid || isAdminOfCentre(resource.data.get('centreId', '')) || isTutorOfCentre(resource.data.get('centreId', '')));
      allow list: if isAdminOfCentre(resource.data.get('centreId', '')) || isTutorOfCentre(resource.data.get('centreId', '')) || (isVerified() && resource.data.studentId == request.auth.uid);
      allow create: if ((isAdminOfCentre(incoming().get('centreId', '')) || isTutorOfCentre(incoming().get('centreId', ''))) && isValidResult(incoming()))
                    || (isVerified() && incoming().studentId == request.auth.uid && isValidResult(incoming()));
      allow update: if (isAdminOfCentre(existing().get('centreId', '')) || isTutorOfCentre(existing().get('centreId', '')))
                    && centreTagUnchanged() && isValidResult(incoming());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // CBT QUESTIONS
    // -------------------------------------------------------------------------
    match /cbt_questions/{questionId} {
      allow read: if isVerified();
      // Centre isolation: only an admin of the record's own centre may write it,
      // and no write may move a record between centres.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged();
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // ACTIVITIES
    // -------------------------------------------------------------------------
    match /activities/{activityId} {
      allow read: if isAdminOfCentre(resource.data.get('centreId', ''));
      allow create: if isVerified();
      allow update, delete: if isAdminOfCentre(existing().get('centreId', ''));
    }

    // -------------------------------------------------------------------------
    // CMS
    // -------------------------------------------------------------------------
    match /cms/{cmsId} {
      allow read: if true;
      // Legacy global collection; the app keeps per-centre content under
      // centreSettings. No browser code writes here, so only the server may.
      allow write: if false;
    }

    // -------------------------------------------------------------------------
    // CBT EXAMS
    // -------------------------------------------------------------------------
    function isValidExam(data) {
      return data.title is string && data.title.size() <= 500
          && (!('status' in data) || data.status in ['Live', 'Scheduled', 'Draft'])
          && (!('frequency' in data) || data.frequency in ['Daily', 'Weekly', 'Mock', 'General', 'Daily (CBT)', 'Weekly (CBT)'])
          && (!('mode' in data) || data.mode in ['MCQ', 'Essay', 'Both']);
    }

    match /cbt_exams/{examId} {
      // A student's submission bumps attemptsCount by one (CbtTab). That is the
      // only exam change a non-staff user may make.
      function examAttemptBump() {
        return request.resource.data.diff(resource.data).affectedKeys().hasOnly(['attemptsCount'])
            && incoming().attemptsCount == existing().get('attemptsCount', 0) + 1;
      }
      allow read: if isVerified();
      allow create: if (isAdminOfCentre(incoming().get('centreId', ''))
                         || isTutorOfCentre(incoming().get('centreId', '')))
                       && isValidExam(incoming());
      allow update: if ((isAdminOfCentre(existing().get('centreId', ''))
                          || isTutorOfCentre(existing().get('centreId', '')))
                         && centreTagUnchanged())
                       || (isVerified() && examAttemptBump());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''))
                       || (isTutorOfCentre(existing().get('centreId', ''))
                           && existing().get('tutorId', '') == request.auth.uid);
    }

    // -------------------------------------------------------------------------
    // MOCK GRADING
    // -------------------------------------------------------------------------
    match /mock_grading/{settingId} {
      allow read: if isVerified();
      // Centre isolation: only an admin of the record's own centre may write it,
      // and no write may move a record between centres.
      allow create: if isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if isAdminOfCentre(existing().get('centreId', '')) && centreTagUnchanged();
      allow delete: if isAdminOfCentre(existing().get('centreId', ''));
    }
    // -------------------------------------------------------------------------
    // CLASS RATINGS
    // -------------------------------------------------------------------------
    function isValidClassRating(data) {
      return data.slotId is string
          && data.studentId is string
          && data.stars is number && data.stars >= 1 && data.stars <= 5;
    }

    match /classRatings/{ratingId} {
      allow read: if isVerified() || isAdmin() || isTutor();
      allow create, update: if isVerified() && isValidClassRating(incoming());
      allow delete: if isAdmin();
    }

    // -------------------------------------------------------------------------
    // STUDY MATERIALS. Uploaded by tutors and centre admins of the centre; read
    // by anyone signed in on that centre's app. PDFs and images are uploaded
    // files, videos are pasted links, so no binary storage is policed here.
    // -------------------------------------------------------------------------
    match /studyMaterials/{matId} {
      allow read: if isVerified();
      allow create: if isTutorOfCentre(incoming().get('centreId', ''))
                    || isAdminOfCentre(incoming().get('centreId', ''));
      allow update: if ((isAdminOfCentre(existing().get('centreId', ''))
                          || (isTutorOfCentre(existing().get('centreId', ''))
                              && existing().get('tutorId', '') == request.auth.uid))
                        && centreTagUnchanged());
      allow delete: if isAdminOfCentre(existing().get('centreId', ''))
                    || (isTutorOfCentre(existing().get('centreId', ''))
                        && existing().get('tutorId', '') == request.auth.uid);
    }

    // -------------------------------------------------------------------------
    // TOS MOCKS (Prompt M). Mocks are owned entirely by Tutorial OS: centres,
    // admins and tutors cannot create, edit, see inside or use them. Every
    // mock collection below is read and written ONLY by the server through
    // the Admin SDK (which bypasses these rules). Browsers get nothing. The
    // default-deny catch-all at the top already blocks them; these explicit
    // blocks keep that guarantee pinned for each collection by name.
    // -------------------------------------------------------------------------
    // -------------------------------------------------------------------------
    // PLATFORM-LEVEL COLLECTIONS (Tutorial OS staff, by the \`tos\` claim)
    // -------------------------------------------------------------------------
    match /platformConfig/{doc}  { allow read: if isTos(); }
    match /platformPlans/{doc}   { allow read: if isTos(); }

    match /mocks/{doc}          { allow read, write: if false; }
    match /mockPapers/{doc}     { allow read, write: if false; }
    match /mockKeys/{doc}       { allow read, write: if false; }
    match /mockAttempts/{doc}   { allow read, write: if false; }
    match /mockScoreTally/{doc} { allow read, write: if false; }
    match /mockLeaderboards/{doc} { allow read, write: if false; }
    match /usernames/{doc}      { allow read, write: if false; }
    match /mockSettings/{doc}   { allow read, write: if false; }
    match /chatGroups/{doc}     { allow read, write: if false; }
    match /chatReports/{doc}    { allow read, write: if false; }
    match /chatMutes/{doc}      { allow read, write: if false; }
  }
}
`;
