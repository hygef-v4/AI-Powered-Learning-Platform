# Bộ đề eval v2: câu vẽ sơ đồ theo khuôn đề PE

**Ngày:** 2026-12-02
**Kế hoạch:** [2026-12-02-ai-grading-eval-v2-plan.md](../../plans/2026-12-02-ai-grading-eval-v2-plan.md)
**Trạng thái:** bản nháp đề và tình huống. Rubric và bài mock: [dataset-review.md](dataset-review.md) (sinh từ `scripts/ai-grading-eval/pe_dataset/`).

Nhóm tự soạn theo khuôn đề PE cũ của SWR302 và SWD392. Tình huống là nghiệp vụ mới, không chép đề gốc. Đề viết bằng tiếng Anh như đề PE. Mỗi câu sơ đồ là một task chấm riêng.

## 1. Kiểm kê đề PE nguồn

Đọc 25 thư mục PE (OCR 143 ảnh đề). Chỉ ghi loại câu và điểm, không lưu nội dung đề.

| Loại sơ đồ | Môn | Điểm trong đề PE | Số đề có câu này |
|---|---|---|---:|
| Context diagram | SWR302 | 2,5 | 9 |
| Use case diagram | SWR302 | 3,8–4,2 (gồm mô tả actor/use case hoặc các ý con) | 19 |
| Use case diagram | SWD392 | 1,5 | 1 |
| Conceptual ERD | SWR302 | 3,0 (gồm mô tả entity) | 4 |
| Conceptual ERD | SWD392 | 1,0 | 4 |
| Logical ERD (PK/FK, kiểu dữ liệu) | SWD392 | 1,5 | 3 |
| State transition / state diagram | SWR302 | 2,0 | 2 |
| State diagram / statechart | SWD392 | 1,5–2,0 | 5 |
| Class diagram (thiết kế chi tiết MVC hoặc mô hình miền) | SWD392 | 1,5–3,0 | 3 |
| Sequence diagram REST có xác thực, phân quyền | SWD392 | 1,5–3,0 | 5 |
| Organization chart | SWR302 | 0,9 | 2 |
| Component diagram | — | — | 0 |

Đề SWR302 đời mới (FA25, SU25, SP24, SU24) dùng khuôn: Context → Use case → Conceptual ERD hoặc State. Đề SWR302 đời cũ chỉ có Use case với các ý con (tên hệ thống, actor, use case, include, extend, hướng nét đứt). Đề SWD392 dùng khuôn: entity → Conceptual ERD → Logical ERD → State → Class MVC → Sequence REST → pattern.

**Chọn 7 loại sơ đồ:** Context, Use case, Conceptual ERD (lấy từ khuôn SWR), Logical ERD, State, Class MVC, Sequence REST (lấy từ khuôn SWD). Bỏ Component (không đề nào có) và Organization chart (2 đề, dưới 1 điểm).

## 2. Cấu trúc bộ đề

| Mã | Tình huống | Câu sơ đồ | Split |
|---|---|---|---|
| SWR-1 | VitaDrop — hiến máu tình nguyện | Context 2,5 · Use case 4,0 · Conceptual ERD 3,0 | dev |
| SWR-2 | ParkMate — gửi xe chung cư | Context 2,5 · Use case 4,0 · Conceptual ERD 3,0 | test |
| SWR-3 | CareNest — chăm sóc người cao tuổi tại nhà | Context 2,5 · Use case 4,0 · Conceptual ERD 3,0 | test |
| SWD-1 | FitHub — đặt lớp tập gym | Logical ERD 1,5 · State 1,5 · Class 1,5 · Sequence 1,5 | dev |
| SWD-2 | ScootGo — thuê xe scooter điện | Logical ERD 1,5 · State 1,5 · Class 1,5 · Sequence 1,5 | test |
| SWD-3 | AutoFix — đặt lịch sửa xe ô tô | Logical ERD 1,5 · State 1,5 · Class 1,5 · Sequence 1,5 | test |

21 task: mỗi loại sơ đồ 3 bối cảnh (1 dev, 2 test). Điểm giữ theo đề PE. Câu Use case và Conceptual ERD của SWR trong đề PE gồm cả phần mô tả; ở đây chỉ chấm sơ đồ nên toàn bộ điểm câu dồn vào sơ đồ.

Tránh các nghiệp vụ đã có trong đề PE nguồn và trong bộ v1 (cầu lông, phòng lab, xếp phòng, workshop, thực tập, cho mượn dụng cụ, tái chế, bảo trì thiết bị, đặt món), để prompt không quen tình huống.

---

## SWR-1 · VitaDrop (dev)

**Problem statement**

A regional blood transfusion center wants to develop a web-based system named VitaDrop to manage voluntary blood donation and the supply of blood units to hospitals.

Donors register an account and keep their health profile up to date (blood type, weight, date of the last donation). Donors can search donation events by date and location and book a donation slot. The system only allows a donor to book if at least 84 days have passed since the last whole-blood donation. Every booking requires the donor to complete a pre-donation health questionnaire. When booking, a donor may optionally register a companion who will donate at the same event. Donors can cancel a booking up to 24 hours before the event.

The event coordinator creates donation events at schools and companies, sets the number of slots for each time window and assigns medical staff to each event. At the event, medical staff check in donors, perform screening (hemoglobin level, blood pressure) and record the result as accepted or deferred with a reason. For accepted donors, medical staff record the collected volume and the system creates a blood unit with a unique barcode.

The lab technician records infectious-disease test results for each blood unit. A unit that passes all tests becomes available in the inventory; otherwise it is discarded. Blood bank staff of partner hospitals send blood requests stating blood type, quantity and urgency. The inventory manager approves a request and dispatches available units, oldest expiry date first.

The system sends reminders and thank-you messages to donors through the VNSMS gateway. After each successful donation, the system sends the donation record to the National Donor Registry so that the donor's national donation history is updated. The administrator manages user accounts and views statistics on donations, deferrals and inventory levels.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the VitaDrop system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the VitaDrop system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the VitaDrop system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn (cho người soạn rubric, không đưa vào đề)**

- Actor: Donor, Event Coordinator, Medical Staff, Lab Technician, Hospital Blood Bank Staff, Inventory Manager, Administrator. Hệ thống ngoài: VNSMS gateway, National Donor Registry.
- Include: Book donation slot → Complete health questionnaire. Extend: Register companion → Book donation slot.
- Entity gợi ý: Donor, DonationEvent, TimeSlot, Booking, HealthQuestionnaire, ScreeningResult, BloodUnit, TestResult, Hospital, BloodRequest, Dispatch.

## SWR-2 · ParkMate (test)

**Problem statement**

The management board of a large apartment complex wants a system named ParkMate to manage monthly parking for residents and short-term parking for visitors.

Residents register their vehicles (license plate, vehicle type, registration document photo) for a monthly parking card. Building management staff verify the documents and approve or reject each registration. To renew a monthly card, the resident must pay the parking fee online through the MoMo payment gateway. When paying for six months or more at once, the resident may choose to apply the prepaid discount of 10%. If the fee is not paid within 7 days after the due date, the system suspends the card automatically.

Residents can create a guest pass for a visitor by entering the visitor's name, license plate and arrival time; the system sends a QR code to the resident to forward to the visitor. At the gate, the license plate recognition camera sends every plate it reads to ParkMate. Security guards view the gate screen, which shows whether the vehicle has a valid card or guest pass, and open the barrier manually when the camera cannot read the plate. Guards record entry and exit times for visitors; visitors pay a fee per hour at the gate.

Residents report parking incidents (scratches, lost items, blocked slots) with photos. Building management staff assign an incident to a guard, update its status and close it with a resolution note. The building manager configures the number of slots for each floor and vehicle type, sets fee rates and views monthly revenue and occupancy reports. The system sends due-date reminders and incident updates to residents by push notification through the Firebase Cloud Messaging service.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the ParkMate system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the ParkMate system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the ParkMate system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn**

- Actor: Resident, Building Management Staff, Security Guard, Building Manager. Hệ thống/thiết bị ngoài: MoMo payment gateway, License plate recognition camera, Firebase Cloud Messaging. Visitor không tương tác trực tiếp với hệ thống (bẫy: không phải actor của use case nào ngoài việc được guard ghi nhận).
- Include: Renew monthly card → Pay parking fee. Extend: Apply prepaid discount → Pay parking fee.
- Entity gợi ý: Resident, Apartment, Vehicle, VehicleRegistration, ParkingCard, Payment, GuestPass, Visit, Incident, Floor/SlotQuota, FeeRate.

## SWR-3 · CareNest (test)

**Problem statement**

A home healthcare company wants to develop a web and mobile system named CareNest that lets families book trained caregivers to visit and care for elderly relatives at home.

A family member registers an account, adds one or more elderly care recipients and books care visits. Every booking requires the family member to select a service package (basic care, nursing care, or dementia care) and a visit schedule. When booking, the family member may optionally request the same caregiver as the previous visit. With the family member's consent, CareNest retrieves the care recipient's medical history from the HealthID national electronic health record system. Payment is made through the VNPay gateway when the booking is confirmed. A visit can be cancelled free of charge more than 12 hours before it starts; later cancellations are charged 50% of the fee.

The care coordinator reviews new bookings and assigns caregivers based on skills, district and availability. Caregivers view their assigned visits, check in with GPS location when they arrive, and record a care log after each visit (vital signs, meals, medication taken, notes). The nurse supervisor reviews care logs; when a vital sign is outside the safe range, the supervisor flags the visit and the system notifies the family member immediately.

Family members can view care logs, rate the caregiver after each visit and send complaints. The care coordinator handles complaints and may replace the caregiver for future visits. The administrator manages accounts, service packages and prices, and views reports on visits, revenue and caregiver ratings.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the CareNest system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the CareNest system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the CareNest system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn**

- Actor: Family Member, Care Coordinator, Caregiver, Nurse Supervisor, Administrator. Hệ thống ngoài: HealthID, VNPay gateway. Người cao tuổi là dữ liệu (CareRecipient), không phải actor (bẫy).
- Include: Book care visit → Select service package. Extend: Request same caregiver → Book care visit.
- Entity gợi ý: FamilyMember, CareRecipient, ServicePackage, Booking, Visit, Caregiver, CareLog, VitalSign, Payment, Rating, Complaint.

---

Phần chung của mọi đề SWD (theo khuôn đề PE SWD392):

> The system is planned to be developed using a client-server architecture:
> - The client will be implemented with React technology.
> - The server will be a REST API following the MVC pattern (e.g., ASP.NET Core Web API, Spring Boot REST, REST API with Node.js).
> - The database will be a relational database such as Microsoft SQL Server, MySQL or PostgreSQL.
> - Communication between client and server is done via HTTP requests/responses using JSON data format.

## SWD-1 · FitHub (dev)

**Problem statement**

A fitness center chain wants to develop a system named FitHub to sell memberships and manage group class bookings across its branches.

Members buy a membership plan (monthly, quarterly or yearly) that gives access to one branch or all branches. Each branch runs group classes such as yoga, spinning and boxing; every class session has a trainer, a room, a start time and a maximum capacity. A member with an active membership can book a class session. If the session still has seats, the booking is confirmed; otherwise the member joins the waiting list. When a confirmed member cancels at least 2 hours before the start time, the first member on the waiting list is confirmed automatically. Cancellations later than that are not allowed.

Receptionists check members in when they arrive for a class. A confirmed booking that is not checked in within 15 minutes after the start time is marked as no-show; members with three no-shows in a month cannot book classes for the next 7 days. When a session starts, the remaining waiting-list bookings expire. Trainers manage their class schedules and view the attendance list. Branch managers create class sessions and view attendance and revenue statistics.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the FitHub system.
- Question 2 (1.5 points): DRAW the state diagram for the ClassBooking entity during the class booking process.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "book class session" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "book class session" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: Member, MembershipPlan, Membership, Branch, Room, Trainer, ClassType, ClassSession, ClassBooking, CheckIn.
- State ClassBooking: Confirmed, Waitlisted, Cancelled, CheckedIn, NoShow, Expired; guard: còn chỗ, hủy ≥ 2 giờ, quá 15 phút, buổi học bắt đầu.
- Sequence: JWT → kiểm vai trò MEMBER → kiểm membership còn hạn và không bị khóa do no-show → kiểm còn chỗ → Confirmed hoặc Waitlisted; nhánh 401/403.

## SWD-2 · ScootGo (test)

**Problem statement**

A city mobility startup wants to build a system named ScootGo for renting electric scooters parked at stations around the city.

Riders register with a phone number and top up a prepaid wallet. Using the mobile web app, a rider can reserve a scooter at a station for up to 10 minutes; if the scooter is not unlocked within that time, the reservation expires. A rider can also start a rental directly by scanning the QR code on a scooter. A rental can start only if the wallet balance is at least 20,000 VND and the scooter battery is above 15%. During the rental, the rider can pause the ride (the scooter is locked but still charged at a lower rate) and resume it. The rental ends when the rider locks the scooter at any station; the system then calculates the fee per minute and deducts it from the wallet. If the balance is not enough, the rental is marked as unpaid and the rider cannot start a new rental until the debt is paid.

Station operators move scooters between stations and mark scooters as under maintenance when they are damaged. Technicians repair scooters and return them to service. The operations manager defines stations, prices per minute and views usage reports.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the ScootGo system.
- Question 2 (1.5 points): DRAW the state diagram for the Rental entity from reservation to payment.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "start rental" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "start rental" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: Rider, Wallet, WalletTransaction, Station, Scooter, Reservation, Rental, RentalPause, PriceRate, MaintenanceRecord.
- State Rental: Reserved, Expired, Active, Paused, Completed, Paid, Unpaid; guard: 10 phút, số dư ≥ 20.000, pin > 15%, đủ/không đủ tiền.
- Sequence: JWT → vai trò RIDER → kiểm không nợ, số dư, pin → khóa xe khỏi đặt trùng → tạo Rental Active; nhánh 401/403/409.

## SWD-3 · AutoFix (test)

**Problem statement**

A car service center wants to develop a system named AutoFix to manage maintenance appointments and repair orders.

Customers register their cars (license plate, model, year) and book service appointments by choosing a date, a time slot and the requested services. When the car arrives, a service advisor inspects it and creates a repair order listing the tasks and the parts needed, with a cost quote. The quote is sent to the customer, who approves or rejects it in the app. Only the owner of the car can approve or reject its repair order. If the customer does not respond within 48 hours, the repair order is cancelled.

After approval, mechanics are assigned to the tasks and update each task as in progress or done. If a needed part is out of stock, the repair order waits for parts until the parts manager receives the part, then work continues. When all tasks are done, the service advisor completes the repair order and the customer pays at the counter or online; the car is then delivered to the customer. The parts manager manages the parts inventory. The center manager views revenue and mechanic productivity reports.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the AutoFix system.
- Question 2 (1.5 points): DRAW the state diagram for the RepairOrder entity from creation to delivery.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "approve repair quote" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "approve repair quote" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: Customer, Car, Appointment, ServiceType, RepairOrder, RepairTask, Mechanic, Part, RepairOrderPart, Payment.
- State RepairOrder: Created, AwaitingApproval, Rejected, Cancelled, Approved, InProgress, WaitingParts, Completed, Paid, Delivered; guard: 48 giờ, thiếu phụ tùng, mọi task xong.
- Sequence: JWT → vai trò CUSTOMER → kiểm khách là chủ xe của repair order (phân quyền theo dữ liệu, bẫy hay thiếu) → kiểm trạng thái AwaitingApproval → Approved; nhánh 401/403/409.

## 3. Bộ test 2 (thêm 2026-12-08)

Bốn đề dưới đây được viết sau lượt test 1 để có dữ liệu chưa từng thấy. Đề theo đúng khuôn các đề trên. Rubric và nhãn sinh bằng cùng quy tắc trong `kinds_*.py`, và được chốt bằng mã băm trước khi chạy AI.

## SWR-4 · PawCare (test2)

**Problem statement**

A veterinary clinic chain wants a web and mobile system named PawCare to manage pet appointments, medical records and grooming services.

Pet owners register an account, add profiles for their pets (name, species, breed, birth date) and book appointments. Every appointment requires the owner to select a service (general check-up, vaccination, surgery consultation). When booking, the owner may optionally add a grooming service to the same visit. An appointment can be cancelled up to 4 hours before its start. Owners pay the service fee online through the VNPay gateway after the visit.

At the clinic, the receptionist checks pets in when they arrive and views the daily appointment list. Veterinarians view the pet's medical history, record the diagnosis and issue prescriptions; every vaccination is recorded in the pet's record. Groomers view their grooming schedule and update the grooming status (waiting, in progress, done) so that owners can follow it. The system sends vaccination reminders and appointment confirmations to owners through the Zalo OA notification service. The clinic manager sets service prices and working schedules and views revenue reports.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the PawCare system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the PawCare system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the PawCare system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn**

- Actor: Pet Owner, Receptionist, Veterinarian, Groomer, Clinic Manager. Hệ thống ngoài: Zalo OA, VNPay. Con vật (Pet) là dữ liệu, không phải actor (bẫy).
- Include: Book appointment → Select service. Extend: Add grooming service → Book appointment.
- Entity gợi ý: PetOwner, Pet, Appointment, Service, Veterinarian, MedicalRecord, Prescription, Medicine, Vaccination, Invoice, GroomingJob.

## SWR-5 · TutorLink (test2)

**Problem statement**

An education startup wants to build a platform named TutorLink that connects parents with private tutors for school subjects.

Parents register an account and post tutoring requests for their children (subject, grade, schedule, budget). Tutors apply to join the platform by submitting their profile, degrees and ID photo; every application must pass an identity check through the eKYC verification service before matching staff approve or reject it. Matching staff review open requests and propose suitable tutors; the tutor receives a class offer and accepts or declines it, and the parent accepts one of the proposed tutors to open a class.

Tuition is paid monthly through the MoMo payment gateway; a parent who has a voucher code may apply it when paying. Lessons can be held at home or online; for online lessons the system creates a meeting link through Google Meet. After each lesson the tutor submits a lesson report, and the parent can review the lesson with a rating and comments. The administrator sets the fee policy (platform commission and tuition ranges) and views revenue reports.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the TutorLink system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the TutorLink system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the TutorLink system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn**

- Actor: Parent, Tutor, Matching Staff, Administrator. Hệ thống ngoài: eKYC, MoMo, Google Meet. Học sinh (Student) không dùng hệ thống, là dữ liệu (bẫy).
- Include: Apply as tutor → Verify identity. Extend: Apply voucher → Pay tuition.
- Entity gợi ý: Parent, Student, TutoringRequest, Subject, Tutor, Proposal, TutoringClass, Lesson, Payment, Review, Voucher.

## SWD-4 · FreshCart (test2)

**Problem statement**

A grocery chain wants to build an online ordering system named FreshCart with same-day home delivery.

Customers register, save one or more delivery addresses and browse products by category. When placing an order, every product in the cart must be in stock, the delivery address must be in a district the store serves, and a voucher code, if entered, must not be expired. A new order waits for online payment; if it is not paid within 15 minutes it is cancelled automatically. A paid order is confirmed and can still be cancelled by the customer before store staff start picking it.

Store staff pick and pack the items; when all items are packed the order is handed over to a shipper and goes out for delivery. The shipper confirms the delivery; if a delivery attempt fails the shipper retries once more, and after two failed attempts the order is returned to the store. The store manager manages products, categories, stock and vouchers and views sales reports.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the FreshCart system.
- Question 2 (1.5 points): DRAW the state diagram for the CustomerOrder entity from placement to delivery.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "place order" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "place order" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: Customer, DeliveryAddress, Category, Product, CustomerOrder, OrderItem, Shipper, Voucher.
- State CustomerOrder: PendingPayment, Confirmed, Cancelled, Picking, Delivering, DeliveryFailed, Returned, Delivered; guard: 15 phút chưa trả, trước khi soạn hàng, đủ hàng, số lần giao.
- Sequence: JWT → vai trò CUSTOMER → kiểm còn hàng, địa chỉ trong vùng giao, voucher còn hạn → tạo đơn PendingPayment; nhánh 401/403/409.

## SWD-5 · StayEasy (test2)

**Problem statement**

A travel company wants to build a homestay booking system named StayEasy.

Hosts list their homestays with a title, nightly price, maximum number of guests and amenities. Guests search listings and request a booking for a date range. Listings with instant booking are confirmed immediately; other listings need the host's approval, and a request that the host does not answer within 24 hours expires. The host may also decline a request. Guests pay online when the booking is confirmed.

A guest can cancel a confirmed booking only if it is their own booking and the cancellation is at least 3 days before the check-in date; the system then refunds the payment. On the check-in day the host checks the guest in; if the guest has not arrived by the end of the day the booking is marked as a no-show. After check-out the booking is completed and the guest can write one review for it. The administrator manages amenities and views booking reports.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the StayEasy system.
- Question 2 (1.5 points): DRAW the state diagram for the Booking entity from request to check-out.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "cancel booking" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "cancel booking" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: Host, Guest, Listing, Booking, Payment, Amenity, ListingAmenity, Review.
- State Booking: Requested, Declined, Expired, Confirmed, Cancelled, CheckedIn, NoShow, Completed; guard: đặt ngay/cần duyệt, 24 giờ không trả lời, trước 3 ngày, khách không đến.
- Sequence: JWT → vai trò GUEST → kiểm khách là chủ booking (phân quyền theo dữ liệu) → kiểm trạng thái Confirmed và còn ít nhất 3 ngày → Cancelled; nhánh 401/403/409.

## 4. Bộ test 3 (thêm 2026-12-08, giao thức đo v3)

Bốn đề dưới đây được viết theo [giao thức đo v3](2026-12-08-eval-protocol-v3.md), trước khi chạy AI. Đề theo đúng khuôn các đề trên. Rubric và nhãn sinh bằng cùng quy tắc trong `kinds_*.py`, và được chốt bằng mã băm trước khi chạy AI.

## SWR-6 · EventHub (test3)

**Problem statement**

An entertainment company wants a web platform named EventHub for selling tickets to concerts, workshops and festivals.

Event organizers create events with a description, date and venue, set ticket types and prices (standard, VIP, early bird) and submit the event for approval; the platform admin reviews pending events and approves or rejects them, and also sets the platform service fees. Attendees register an account, search events and buy tickets. Every ticket purchase requires the attendee to choose a seat or zone. Attendees pay through the ZaloPay gateway; an attendee who has a promo code may apply it when paying. After payment the system sends the e-ticket with a QR code to the attendee through an email service. An attendee may request a refund up to 7 days before the event.

On the event day, check-in staff scan the QR code on each ticket at the gate and see whether the ticket is valid. Organizers view the attendee list and the sales report of their events. Performers are listed on the event page but never use the system.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the EventHub system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the EventHub system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the EventHub system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn**

- Actor: Event Organizer, Attendee, Check-in Staff, Platform Admin. Hệ thống ngoài: ZaloPay, Email Service. Nghệ sĩ biểu diễn (Performer) không dùng hệ thống (bẫy).
- Include: Buy ticket → Choose seat. Extend: Apply promo code → Pay ticket order.
- Entity gợi ý: Organizer, Event, Venue, TicketType, Attendee, TicketOrder, Ticket, Payment, CheckIn, RefundRequest, PromoCode.

## SWR-7 · HomeFix (test3)

**Problem statement**

A home services company wants a mobile system named HomeFix that connects households with repair technicians (electrical, plumbing, air conditioning).

Customers register, save their service addresses and submit repair requests by choosing a service category and describing the problem; a customer who has photos of the damage may attach them to the request. Dispatchers review open requests and assign a technician; when assigning, the system always estimates the travel distance between the technician and the job address using the Google Maps API. The system notifies customers about job updates by SMS through an SMS gateway.

The assigned technician inspects the problem and sends a price quote; the customer approves the quote before the work starts. When the work is done the technician completes the job with photos, the customer pays the bill through the VietQR payment service and rates the technician. A customer who is unhappy can file a complaint, which a support agent resolves. Technicians buy spare parts from suppliers by phone, outside the system. The administrator manages the service catalog and views revenue reports.

**Questions**

- Question 1 (2.5 points): Draw a context diagram to describe the scope of the HomeFix system described in this exam paper.
- Question 2 (4.0 points): Draw a use case diagram for the HomeFix system based on your answer in Question 1. Use case names must begin with a verb followed by an object. Show include and extend relationships where they apply.
- Question 3 (3.0 points): Draw a conceptual ERD for the HomeFix system based on your answers in Question 1 and Question 2.

**Điểm cài sẵn**

- Actor: Customer, Technician, Dispatcher, Support Agent, Administrator. Hệ thống ngoài: VietQR, Google Maps API, SMS Gateway. Nhà cung cấp phụ tùng (Supplier) liên hệ ngoài hệ thống (bẫy).
- Include: Assign technician → Estimate travel distance. Extend: Attach problem photo → Submit repair request.
- Entity gợi ý: Customer, ServiceAddress, ServiceCategory, RepairRequest, Technician, RepairJob, Quote, Payment, Rating, Complaint, SparePart.

## SWD-6 · JobLink (test3)

**Problem statement**

A recruitment agency wants to build a job portal named JobLink.

Companies register and their recruiters post job openings with a title, maximum salary, application deadline and required skills (with the minimum years of experience for each skill). Candidates create a profile, upload a CV and apply for jobs. A new application is screened by the recruiter: applications whose CV does not match are rejected, matching ones are invited to interviews. A candidate who passes all interview rounds receives a job offer, which they can accept before it expires or decline. Each application has at most one offer.

A candidate can withdraw their own application only while it is still submitted or under screening and no interview has been scheduled. The agency administrator manages skills and views recruitment reports.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the JobLink system.
- Question 2 (1.5 points): DRAW the state diagram for the Application entity from submission to the final decision.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "withdraw application" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "withdraw application" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: Company, Recruiter, JobPosting, Candidate, Application, Skill, JobSkill, Interview, JobOffer.
- State Application: Submitted, Screening, Rejected, Withdrawn, Interviewing, Offered, Hired, OfferDeclined; guard: CV khớp/không khớp, qua mọi vòng, trước khi offer hết hạn.
- Sequence: JWT → vai trò CANDIDATE → kiểm ứng viên là chủ hồ sơ (phân quyền theo dữ liệu) → kiểm trạng thái Submitted/Screening và chưa có lịch phỏng vấn → Withdrawn; nhánh 401/403/409.

## SWD-7 · BusGo (test3)

**Problem statement**

An intercity bus company wants to build an online ticketing system named BusGo.

Bus operators manage their buses; each route has an origin, a destination and an ordered list of stop stations, and each trip runs one bus on one route at a departure time. Passengers search trips and book seats. When booking, the trip must not have departed, every chosen seat must still be free, and a passenger can book at most 5 seats at once. Booked seats are held for 10 minutes; if they are not paid in time the tickets expire. A paid ticket is issued and can be cancelled at least 24 hours before departure, after which the payment is refunded.

On the departure day the driver's assistant scans the ticket when the passenger boards; if the bus departs and the passenger has not boarded, the ticket is marked as a no-show. The ticket is completed when the trip ends. The operator manager views occupancy reports.

[Phần kiến trúc chung]

**Questions**

- Question 1 (1.5 points): DRAW the logical ERD (with primary/foreign keys and basic data types) for the BusGo system.
- Question 2 (1.5 points): DRAW the state diagram for the Ticket entity from seat selection to the end of the trip.
- Question 3 (1.5 points): DRAW a class diagram (detailed design) showing the client-side and server-side classes (Controller, Service, Repository) used for the "book seats" function.
- Question 4 (1.5 points): DRAW a sequence diagram for the "book seats" function between client and server (REST API) with authentication and authorization.

**Điểm cài sẵn**

- Bảng gợi ý: BusOperator, Bus, Route, Trip, Passenger, Ticket, Station, RouteStop, Payment.
- State Ticket: Held, Expired, Issued, Cancelled, Boarded, NoShow, Refunded, Completed; guard: chưa trả, trước 24 giờ, ngày khởi hành, khách chưa lên xe.
- Sequence: JWT → vai trò PASSENGER → kiểm chuyến chưa chạy, ghế còn trống, tối đa 5 ghế → tạo vé Held; nhánh 401/403/409.
