# UML and requirements diagram grading guide v0.2.3

This reference covers SWR302 (Software Requirements) and SWD392 (Software Design).
Rule IDs match the Vietnamese `uml-grading-skill/SKILL.md`, which has longer explanations. The
[Draw.io XML notes] explain how Draw.io stores diagram evidence.
<!-- Reference figures appear at the end of each section. The prompt loader drops figure lines and comments. -->

## Sources

- [OMG] — Object Management Group, *Unified Modeling Language*, v2.5.1 (formal/2017-12-05). [Local PDF](../../../../../uml-grading-reference/OMG%20-%20UML%202.5.1.pdf)
- [GOM] — Hassan Gomaa, *Software Modeling and Design*, Cambridge University Press, 2011. [Local PDF](../../../../../uml-grading-reference/Software%20Modeling%20and%20Design%20UML%2C%20Use%20Cases%2C%20Patterns%2C%20and%20Software%20Architectures%20by%20Hassan%20Gomaa.pdf)
- [WIE] — Karl Wiegers and Joy Beatty, *Software Requirements*, 3rd edition, Microsoft Press, 2013. [Local PDF](../../../../../uml-grading-reference/Software%20Requirements%203%2C%203rd%20Edition.pdf)
- SWD and SWR — Course slides from [SWD392 slides](../../../../../uml-grading-reference/1_SWD392.zip) and [SWR302 slides](../../../../../uml-grading-reference/1_SWR302.zip). Ch and S identify chapter and slide.
- PE — Course practical-exam instructions. Examples of exam requirements help interpret scope, and the active rubric supplies points.

Page numbers refer to the printed pages. Source links and figures are for human lookup. Apply the rule text below.

## How to use this guide

1. The rubric decides what earns points. This guide explains whether notation is valid, which notation a
   course expects, and which differences must not lose points. Never add a criterion the rubric does not state.
2. The assignment and rubric determine what is required. Course slides and textbooks determine the method and
   non-UML notation. OMG UML 2.5.1 defines valid UML notation. Identify any stricter course rule as such.
3. Rule levels:
   - MUST: a violation is a notation error when the rubric item assesses that notation.
   - MAY: optional or alternative notation. Never deduct for it unless the rubric explicitly requires
     that element; then grade that requirement as written.
   - COURSE: course convention. Apply it only to the course it belongs to. If the course is unclear, accept either
     convention.
   - TASK: apply only when the assignment asks for it.
   - REVIEW: lecturers have not decided. Do not deduct; mention it in feedback if relevant.
4. When a score relies on a numbered rule, name its ID in reason. For rules without an ID in the original skill,
   cite the section or source without inventing a code.
5. Penalize one root cause once, under the rubric item it belongs to.
6. Accept equivalent names, layouts and valid alternative solutions. Examples in books and slides show one valid
   drawing, not the only one.
7. If evidence is missing because of the summary (an end 'không gắn hình', '(nhãn bị cắt)', '…(đã cắt)', an
   unrecognized shape, or a diagram pasted as an image), do not deduct; set requiresReview when the item depends on
   it.

## Reading the diagram summary

- 'Trang N "…"' is the name of the page tab, not a drawn shape. A system boundary or frame exists only when a listed
  shape encloses other shapes ('… trong <that shape>'); without one, the diagram has no boundary.
- '(chiều đã vẽ: A extend B)' or '(chiều đã vẽ: A include B)' states the direction the student drew, read from the
  arrowhead. Compare it with the rubric: when the rubric asks for B extend A, the drawn direction is reversed.
- 'hình X (shape) trong Y': shape X lies inside shape Y. Draw.io shape names:
  - umlActor = actor
  - ellipse = use case, process bubble or Chen attribute
  - chữ nhật = rectangle (class box, entity, external entity, system boundary)
  - swimlane with child text cells = class compartments
  - umlLifeline = lifeline
  - startState / endState = initial / final node
  - rhombus = decision, choice or Chen relationship
  - line = separator or fork/join bar
  - folder = package
  - component or module = component
  - providedRequiredInterface / requiredInterface = interface ball / socket
- A class drawn in one HTML cell shows its compartments separated by ' | '.
- 'nối A — B (...)': an edge between A and B.
  - A — B is only the drawing order. Direction and kind come from the symbol at each end:
    'đầu "B" [id]: <symbol>'.
  - An end without a listed symbol has none.
  - 'không đầu nào có ký hiệu' = plain line.
  - 'nét đứt' = dashed; 'nét liền' = solid.
  - 'nhãn …' after an end = label at that end (multiplicity, role).
  - Text after '):' = middle label (name, stereotype, guard, message).
  - 'qua hình con X' = attached to an unnamed child shape, such as an activation bar of that lifeline.
- '[cạnh X]' identifies an edge. 'cạnh [X]' as an endpoint means that this connector attaches to an edge.
- '[y nguồn/đích …]' gives vertical coordinates of a sequence message on its page. Compare coordinates within the
  same sequence and operand. A lower y is above a higher y. XML and output line order do not establish message order.
  'khung X' identifies a containing frame when known. Overlapping or missing positions do not prove an order.
- 'mỗi "B" có X "A"' inside a crow's-foot edge states the cardinality those end symbols mean: each B
  relates to X instances of A. Use it as written; do not derive the direction again.
- '[tô đặc]' after an unlabelled shape means a solid dark fill. An unlabelled filled ellipse is a filled dot
  (initial node or initial pseudostate, SM-02, AC-01); a filled rectangle or line is a fork/join bar.
- 'nhãn in nghiêng', 'nhãn gạch chân' and their 'có đoạn' forms describe visible font styling. A partially formatted
  label does not prove the whole label uses that style. Table and relative x/y hints describe positions, not roles.
- 'chưa rõ thứ tự dọc', 'không thấy hình', 'nhãn rời, chưa gắn đầu cạnh' and the hidden-element notice identify
  limited evidence. Review only the criteria that depend on that missing information.
- End symbols and their usual meaning:

| Symbol in summary | Usual meaning |
|---|---|
| tam giác rỗng, solid line | Generalization; the triangle touches the general (parent) element |
| tam giác rỗng, dashed line | Realization; the triangle touches the interface |
| tam giác đặc | Synchronous message, or a filled arrowhead. Not a valid generalization |
| mũi tên mở | Navigability; dependency, «include», «extend» (dashed); asynchronous message; reply (dashed); create (dashed) |
| mũi tên nhọn đặc | Draw.io default arrow. Fine for flows, transitions and messages |
| thoi rỗng | Aggregation; the diamond touches the whole |
| thoi đặc | Composition; the diamond touches the whole |
| chấm tròn rỗng | Provided interface (ball) |
| nửa vòng tròn | Required interface (socket) |
| chấm tròn đặc | UML end-ownership dot, or found/lost message. In OMT figures it meant "many"; do not read it as a multiplicity |
| ER bắt buộc một, ER một, ER không hoặc một, ER nhiều, ER một hoặc nhiều, ER không hoặc nhiều | Crow's foot cardinality at that end: 1, 1, 0..1, many, 1..*, 0..* |

## Use case diagram

- UC-01 MUST — Draw a use case as an ellipse with its name inside or below. [OMG] §18.1.4 p. 641, [GOM] p. 15.
- UC-02 MAY in UML, COURSE in SWR302 — A rectangular system boundary with its name in the upper left contains use cases. Actors remain outside. [OMG] §18.1.4 p. 641, [GOM] p. 15, SWR302 PE.
- UC-03 MUST name the actor, MAY choose its form — A stick figure, a rectangle marked «actor», or an icon is valid. [OMG] §18.1.4 p. 642 figs. 18.6–18.8, §18.2.1 p. 647.
- UC-04 MUST — Draw actor participation as a solid binary association to a use case, component or class. [OMG] §18.2.1 p. 647, [GOM] p. 15.
- UC-05 MUST — Label the dashed, open-headed arrow «include» and point it from the including use case to the included use case. [OMG] §18.1.4 fig. 18.4 p. 642, [GOM] fig. 2.1 p. 15, [WIE] fig. 8-6 p. 155.
- UC-06 MUST — Label the dashed, open-headed arrow «extend» and point it from the extending use case to the extended use case. [OMG] §18.1.4 fig. 18.3 p. 642, [GOM] p. 15, [WIE] fig. 8-5 p. 155.
- UC-07 MAY — An extend condition or extension point may appear in a note or on the relationship label. [OMG] §18.1.4 p. 642, [GOM] fig. 6.11 p. 86.
- UC-08 MAY — An actor or use-case generalization, when drawn, is solid with a hollow triangle at the general element. [OMG] §9.2.4.2 p. 102, SWD Ch06 S18.
- UC-09 MAY — Actor–use case associations can be plain or show navigability. In Wiegers's convention an arrow into a use case may mark the primary actor, and an arrow into an actor may mark a secondary actor. [WIE] p. 148, [OMG] §11.5.4 p. 202.
- UC-10 MUST — Use cases of the same subject cannot have a plain association with each other. Use include, extend or generalization as appropriate. [OMG] §18.1.3 p. 640.
- UC-11 MUST — Do not connect actors with a plain association. Actor generalization is valid. [OMG] §18.2.1 p. 647.
- UC-12 COURSE — Use a verb and object for the use case name in SWR302. [WIE] p. 148, SWR Ch08 S4, SWR302 PE, [GOM] p. 26. SWR Ch08 S11 uses different wording for the specification template.
- UC-13 COURSE — The primary actor initiates the use case. A secondary actor participates. [GOM] p. 80, SWD Ch06 S13, [WIE] p. 148.
  Judge each actor–use case link by who the assignment says does it:
  - The assignment gives the use case to a human actor: a link from a different human actor is wrong.
  - The assignment gives it to no human (the system or an external service does it, such as sending a notice, verifying
    or calculating): the student must still pick a human actor who starts, oversees or benefits from it. Accept the one
    human actor the student linked, next to the external system. Never count that link as extra or wrong.
  - An actor who only receives a message or result needs no link: do not deduct when that link is absent.
- UC-14 COURSE — A use case describes interactions that deliver value. Avoid treating each small processing step as a use case. [GOM] pp. 15, 88, [WIE] p. 147.
- UC-15 MAY — Include and extend are optional unless requested. Apply the appropriate notation when it is within the assessed rubric. [WIE] p. 156.
- UC-16 TASK — Check the named boundary, actor and use-case counts, participation and specified include/extend pairs only when required by the task. SWR302 PE use-case diagram rubric.
- REVIEW for UC-05 and UC-06 — When a dashed relation has the correct label and direction but uses a different arrowhead such as Draw.io's default, flag the unsettled notation convention without deducting for the arrowhead alone. [OMG] §18.1.4 p. 642, [Draw.io XML notes] §9.

![Use case notation, Gomaa Fig 2.1](../../../../../uml-grading-reference/images/uc-gomaa-fig2-1.png)

![Use case diagram, Wiegers Fig 8.2](../../../../../uml-grading-reference/images/uc-wiegers-fig8-2.png)

![Extend, Wiegers Fig 8.5](../../../../../uml-grading-reference/images/uc-wiegers-fig8-5-extend.png)

![Include, Wiegers Fig 8.6](../../../../../uml-grading-reference/images/uc-wiegers-fig8-6-include.png)

![Extend with condition, Gomaa Fig 6.11](../../../../../uml-grading-reference/images/uc-gomaa-fig6-11-extend-condition.png)

![Extend, OMG Fig 18.3](../../../../../uml-grading-reference/images/uc-omg-fig18-3-extend.png)

![Include, OMG Fig 18.4](../../../../../uml-grading-reference/images/uc-omg-fig18-4-include.png)

![Actor notations, OMG Fig 18.6-18.8](../../../../../uml-grading-reference/images/uc-omg-fig18-6-8-actor.png)

![SWD slide Ch02 S3](../../../../../uml-grading-reference/images/slide-swd-ch02-s3-usecase.png)

![SWD slide Ch06 S18 include/extend](../../../../../uml-grading-reference/images/slide-swd-ch06-s18-include-extend.png)

## Use case specification

- UCS-01 COURSE — Use a unique ID and short, goal-oriented name. [WIE] p. 150, SWR Ch08 S11.
- UCS-02 COURSE — Summarize the purpose in a short description. [WIE] p. 150, [GOM] p. 80, SWR Ch08 S11.
- UCS-03 COURSE — Identify the primary actor and name any participating secondary actors. [GOM] p. 80, SWR Ch08 S11.
- UCS-04 COURSE — Record the event that starts the use case in the trigger field. A precondition belongs in its own field. [WIE] pp. 150–151, SWR Ch08 S11.
- UCS-05 COURSE — State any preconditions the system can verify before the flow starts. [WIE] pp. 150–151, [GOM] p. 80.
- UCS-06 COURSE — Explain the observable or internal state after successful completion. [WIE] pp. 150–151, [GOM] p. 80.
- UCS-07 COURSE — Number the normal-flow steps and identify who acts at each step. Show actor input and system response where applicable. [WIE] pp. 150, 152, [GOM] p. 80, SWR Ch08 S11.
- UCS-08 COURSE — An alternative successful flow identifies the step where it branches and may rejoin the main flow. [WIE] p. 152, [GOM] pp. 79–80.
- UCS-09 COURSE — An exception names what prevents success and how the system handles it. Two successful routes to one goal can be flows of the same use case. [WIE] pp. 152–153.
- UCS-10 MAY — Priority, frequency, business-rule IDs, other information, assumptions and open issues are optional unless the task requires them. [WIE] fig. 8-3 pp. 149–150, SWR Ch08 S11.
- UCS-11 MAY — Accept Wiegers's numbering such as 4.0 for the main flow, 4.1 for an alternative, and 4.0.E1 for an exception. [WIE] p. 151.
- UCS-12 COURSE — If the task uses Gomaa's template, use its name, summary, dependencies, actors, preconditions, main and alternative sequences, nonfunctional requirements, postconditions and open questions as applicable. [GOM] p. 80.
- TASK — Follow an explicitly required template. When the task assesses consistency with the use case diagram, match the use case and actors. SWR302 PE instructions, [WIE] fig. 8-3 pp. 149–150, [GOM] p. 80.

![Use case specification template, Wiegers Fig 8.3](../../../../../uml-grading-reference/images/ucspec-wiegers-fig8-3.png)

## Context diagram in the Wiegers DFD style (SWR302)

- CTX-01 COURSE — Draw the entire system as one black-box circle. Leave internal processes, objects and data outside this view. [WIE] pp. 93, 227, SWR Ch12 S7 table 12-2.
- CTX-02 COURSE — Draw relevant external user groups, organizations, systems or devices as rectangles. [WIE] pp. 93, 227.
- CTX-03 COURSE — Label each arrow between the system and an external entity with its data, control or material flow. [WIE] fig. 5-6 pp. 92–93, p. 148.
- CTX-04 COURSE — Leave internal stores and subprocesses out of the context diagram. [WIE] p. 227.
- CTX-05 COURSE — Use the circle and rectangle notation consistently for this view. Apply the specified notation when a task asks for a COMET context class diagram. If the expected notation is unclear, REVIEW. [WIE] pp. 92–93, [GOM] pp. 104–111, original SKILL.md Appendix B.

![Context diagram, Wiegers Fig 5.6](../../../../../uml-grading-reference/images/context-wiegers-fig5-6.png)

## Ecosystem map, feature tree and event list (SWR302)

Use these only when the task requests them (SWR Ch05 S6). These models have no rule IDs in the original skill.

- TASK — In an ecosystem map, draw each related system as a box, including indirect neighbors. Lines indicate communication and labeled arrows show key flows. [WIE] fig. 5-7 p. 94.
- TASK — A feature tree starts at the product and branches into features and subfeatures, up to three levels. [WIE] fig. 5-8 p. 95.
- TASK — An event list records business, temporal and signal events. Cross-check its external sources with the scope models if requested. [WIE] p. 96.

![Ecosystem map, Wiegers Fig 5.7](../../../../../uml-grading-reference/images/ecosystem-wiegers-fig5-7.png)

![Feature tree, Wiegers Fig 5.8](../../../../../uml-grading-reference/images/featuretree-wiegers-fig5-8.png)

## Data flow diagram (SWR302)

- DFD-01 COURSE — In the Wiegers notation, processes are bubbles, external entities are rectangles, stores are parallel lines and flows are arrows. [WIE] fig. 12-1 p. 227, SWR Ch12 S10–11.
- DFD-02 COURSE — Process to store means write, store to process means read and both directions indicate an update. [WIE] p. 227.
- DFD-03 COURSE — For the Wiegers convention, route process-to-process exchange through a store and avoid direct store-to-store or external entity-to-store flows. [WIE] p. 228.
- DFD-04 REVIEW — DFD arrows describe data flow. Do not infer execution order from them. [WIE] p. 228.
- DFD-05 REVIEW — A verb and object are a naming convention for processes. [WIE] p. 229.
- DFD-06 REVIEW — A process may use hierarchical numbering, such as 3 at level 0 and 3.1 and 3.2 in its child view. [WIE] p. 229.
- DFD-07 REVIEW — Eight to ten processes is a readability guideline. [WIE] p. 229.
- DFD-08 REVIEW — A process with only inputs or only outputs deserves a closer look. [WIE] p. 229.
- DFD-09 COURSE — Balance boundary flows between parent and child views. Every context-diagram flow must appear at level 0. [WIE] pp. 227–228.

![Level 0 DFD, Wiegers Fig 12.1](../../../../../uml-grading-reference/images/dfd-wiegers-fig12-1.png)

## Context class diagram in COMET (SWD392)

- CCD-01 COURSE — Represent the software system as one aggregate class stereotyped «software system» or «system». [GOM] p. 107 and figs. 7.20, 7.23.
- CCD-02 COURSE — Use «external user», «external device» («external input device», «external output device» or «external I/O device»), «external system» or «external timer». [GOM] pp. 107–108 fig. 7.22.
- CCD-03 COURSE — Name each association to the system and give its multiplicities. [GOM] pp. 109–110 fig. 7.23.
- CCD-04 COURSE — Use «external user» for users with standard I/O and the relevant «external … device» stereotype for application-specific hardware. [GOM] pp. 108, 111.
- CCD-05 COURSE — When assessing consistency with a use case, match its more abstract actors to corresponding external classes. [GOM] pp. 104–111, SWD Ch07 S22.

![Context class diagram, Gomaa Fig 7.23](../../../../../uml-grading-reference/images/contextclass-gomaa-fig7-23.png)

![SWD slide Ch07 S19](../../../../../uml-grading-reference/images/slide-swd-ch07-s19-system-context-class.png)

## Class diagram

- CL-01 MUST name the class, MAY show other compartments — Use a rectangular box with the name on top. [OMG] §9.2.4.1 p. 101, [GOM] pp. 15–16.
- CL-02 MAY — A suppressed compartment gives no evidence about its contents. [OMG] §9.2.4.1 p. 101.
- CL-03 MAY — An attribute can show `visibility name : Type [multiplicity] = default`. Type, visibility and multiplicity may be hidden unless required by the rubric. [OMG] §9.5.4 pp. 113–114.
- CL-04 MUST when shown — Format operations as `visibility name(parameters) : returnType`, using the displayed signature details. [OMG] §9.6.4 p. 117.
- CL-05 MAY — Visibility symbols are + public, - private, # protected and ~ package. [OMG] §9.5.4 p. 113, [GOM] p. 17, SWD Ch02 S6.
- CL-06 MAY — Mark an abstract class by italicizing its name or adding {abstract}. [OMG] §9.2.4.1 p. 101.
- CL-07 MUST when shown — An interface is a classifier with «interface» or a lollipop for a provided interface. Use a socket for a required interface. [OMG] §10.4.4 p. 172, [GOM] pp. 206–207.
- CL-08 MUST when shown — Write a stereotype as «name». [OMG] §9.2.4.1 p. 101, [GOM] pp. 24, 107.
- CL-09 MAY — Show constraints or tagged values in braces, such as {version = 1.0}. [GOM] pp. 25, 103.
- CL-10 MUST when shown — Draw an association as a solid line. An open arrow can show navigability and a small filled triangle beside the name can show its reading direction. [OMG] §11.5.4 pp. 201–202, [GOM] pp. 16, 95.
- CL-11 MUST when shown — Put multiplicities such as `1`, `0..1`, `*` or `1..*` near the relevant association end, without square brackets. [OMG] §§7.5.4.1, 11.5.4 pp. 34, 202, [GOM] p. 17.
- CL-12 MAY — An omitted multiplicity gives no evidence of its value. Deduct for omission only when the rubric requires it. [OMG] §11.5.4 p. 202.
- CL-13 MUST when shown — Draw aggregation with a hollow diamond at the whole end. [OMG] §11.5.4 p. 202, [GOM] p. 17.
- CL-14 MUST when shown — Draw composition with a filled diamond at the whole end. If written, its upper multiplicity at that end is at most 1. [OMG] §§9.5.3, 11.5.4 pp. 112, 202, [GOM] p. 17.
- CL-15 MUST when shown — Draw generalization as a solid line with a hollow triangle at the superclass. [OMG] §9.2.4.2 p. 102, [GOM] p. 17.
- CL-16 MUST when shown — Draw realization as a dashed line with a hollow triangle at the interface. [OMG] §7.7.4 p. 39, [GOM] p. 207.
- CL-17 MUST when shown — Draw dependency as a dashed line with an open arrowhead toward the supplier. [OMG] §7.7.4 p. 39.
- CL-18 MUST when shown — Attach an association class to its association with a dashed line. [OMG] §11.5.4 p. 202, SWD Ch07 S11, SWD392 SU25 RE Q1.
- CL-19 MUST when shown — Draw a ternary association as a diamond linked to its three classifiers. [GOM] p. 99.
- CL-20 MUST when interpreted — An explicit filled dot at a UML association end denotes ownership. Multiplicity comes from text such as `*`, not the OMT dot used in some slides. [OMG] §11.5.4 p. 202, SWD Design Pattern S65.
- COURSE — When COMET is required, accept labels or USDP icons for «entity», «boundary», «control», «application logic». Boundary includes «user interaction», «proxy» and «device I/O» («input», «output», «input/output»). Control includes «coordinator», «state dependent control» and «timer». Application logic includes «business logic», «algorithm» and «service». Compatible stereotypes can coexist. These course stereotypes apply through UML's stereotype mechanism. [GOM] fig. 2.14 pp. 24–25, fig. 8.1 p. 116, p. 194, [OMG] §22.3 p. 680.
- TASK — Grade the requested modeling level. Analysis/domain models may omit operations. Design class models show the requested operations, visibility and types. [GOM] pp. 27, 103–104, 112, [WIE] p. 248, SWD392 PE part 2.

![Class relationships, Gomaa Fig 2.3](../../../../../uml-grading-reference/images/class-gomaa-fig2-3.png)

![Visibility, Gomaa Fig 2.4](../../../../../uml-grading-reference/images/class-gomaa-fig2-4-visibility.png)

![COMET stereotypes, Gomaa Fig 2.14](../../../../../uml-grading-reference/images/class-gomaa-fig2-14-stereotypes.png)

![Entity class model, Gomaa Fig 7.25](../../../../../uml-grading-reference/images/class-gomaa-fig7-25-entity-model.png)

![SWD slide Ch07 S8 association](../../../../../uml-grading-reference/images/slide-swd-ch07-s8-association.png)

## ERD, data dictionary and CRUD matrix

- ERD-01 COURSE — Use Chen or crow's foot consistently. The permitted choices follow the task and course policy. [WIE] pp. 246–248, original SKILL.md Appendix B.
- ERD-02 MUST — Draw entities as rectangles with singular nouns. [WIE] p. 246.
- ERD-03 MUST in Chen — Draw a relationship as a named diamond linked to its entities. [WIE] fig. 13-1 p. 247.
- ERD-04 MUST in Chen — Place cardinality such as 1, M or an explicit count on the lines. [WIE] fig. 13-1 p. 247.
  Chen 1/N/M states only the maximum: 1 satisfies a required 0..1 or 1, and N or M satisfies 0..* or 1..*. Do not
  deduct a missing minimum unless the rubric requires it.
- ERD-05 MUST in crow's foot — Put the relationship name on the line. A bar means one, a crow's foot means many and a circle allows zero. [WIE] fig. 13-2 p. 247.
  The symbol at an end counts the entity at that end per one instance of the other entity: in a summary line
  'đầu "A": ER không hoặc nhiều; đầu "B": ER bắt buộc một', one B has zero or more A, and each A has exactly one B.
  Check both ends against the business rule; symbols swapped between the ends are a reversed cardinality.
  In a logical or physical model, which table is the parent and which is the child follows the assignment and
  rubric (the table that should hold the FK), not the FK the student drew.
  When neither the assignment nor the rubric states the maximum or minimum of a relationship, accept any reasonable
  value; do not deduct for a stricter reading of your own.
  A join table resolves a many-to-many relationship when it has a reference column or a line for each side, even if a
  parent table is not drawn (the missing table is deducted under the item that requires tables).
- ERD-06 MAY — A UML class diagram with operations omitted may model data when the task does not disallow it. [WIE] fig. 13-3 p. 248.
- ERD-07 TASK — A conceptual ERD represents business data. Logical and physical models specify database structure at the level requested. [WIE] pp. 245–246.
- ERD-08 TASK — Show PKs, FKs and basic types in the logical ERD when required. Accept labels, underlines or clear key icons. SWD392 PE part 1.3, original SKILL.md Appendix B.
- ERD-09 TASK — Trace entities to the context and use cases when the task asks for that derivation. [WIE] p. 245, SWR302 FA25 PE instructions.
- TASK — In a data dictionary use + for composition of fields, parentheses for optional fields and `m:n{…}` for repeated groups. [WIE] pp. 248–251.
- TASK — A CRUD matrix uses use cases as rows, entities as columns and C/R/U/D as operations. A column lacking a create or delete operation can reveal a missing requirement. [WIE] fig. 13-5 pp. 251–252.

![ERD in Chen notation, Wiegers Fig 13.1](../../../../../uml-grading-reference/images/erd-wiegers-fig13-1-chen.png)

![ERD in crow's foot notation, Wiegers Fig 13.2](../../../../../uml-grading-reference/images/erd-wiegers-fig13-2-crowsfoot.png)

![Data model as UML class diagram, Wiegers Fig 13.3](../../../../../uml-grading-reference/images/erd-wiegers-fig13-3-uml.png)

![CRUD matrix, Wiegers Fig 13.5](../../../../../uml-grading-reference/images/crud-wiegers-fig13-5.png)

## Sequence diagram

- SQ-01 MUST — Draw a lifeline with a head box and a vertical line, often dashed. Time runs downward. [OMG] §17.3.4.1 p. 572, [GOM] p. 19.
- SQ-02 MUST — Give a lifeline an identifier such as `objectName : ClassName`, `: ClassName` or `objectName`. An interaction lifeline name is not underlined. [GOM] pp. 16, 18.
- SQ-03 MUST for synchronous calls — Use a solid line and filled head. [OMG] §17.4.4 p. 577, [GOM] p. 22.
- SQ-04 MUST for asynchronous messages — Use a solid line and open head. [OMG] §17.4.4 p. 577.
- SQ-05 MAY — Draw a reply with a dashed line and either an open or filled head. The label can be omitted when the corresponding call is clear. [OMG] §17.4.4 pp. 577–578.
  Judge the return order only among the lifelines that are drawn: a layer the student did not draw is not skipped by the
  reply. An error reply (for example 401 or 403) may go straight back from the lifeline that rejects the request.
- SQ-06 MUST for create messages — Use a dashed line with an open head. [OMG] §17.4.4 p. 577.
- SQ-07 MAY — Mark destruction with an X at the end of the lifeline. [OMG] §17.4.4.2 p. 578.
- SQ-08 MAY — Draw an activation bar as a narrow rectangle on the lifeline. [OMG] §17.2.4.4 p. 569, [GOM] p. 19.
- SQ-09 MUST for an alt fragment — Separate operands with dashed lines. A guard is written in brackets, and at most one operand runs. [OMG] §17.6.3.7 p. 583, [GOM] pp. 148–149 fig. 9.10.
- SQ-10 MUST when used — `opt` executes an operand zero or one time, `loop` repeats, `break` replaces the rest of the enclosing fragment, `par` expresses concurrency, and `ref` refers to an interaction. [OMG] §§17.6.3.8–17.6.3.17, 17.7.4.1 pp. 583–584, 591, [GOM] p. 182.
- SQ-11 MAY — Message numbering is optional on sequence diagrams. COMET uses it to align messages with a communication diagram. [GOM] pp. 136, 148, SWD Ch02 S8.
- SQ-12 MAY — Read message order, source and destination. Vertical distances do not convey elapsed time by default. [GOM] p. 19.
- SWD-SEQ-AUTH TASK — If required for the REST scenario, authenticate and authorize before the business call. The invalid branch returns an error and stops. Accept equivalent mechanisms and names. SWD392 PE part 2.
- SWD-SEQ-LAYER TASK — When the task ties the interaction to a design class diagram, match its lifelines and operations to the corresponding Controller/Service/Repository classes. SWD392 PE part 2, see X-08.
- MAY — At analysis level, accept simple messages without separate sync and async types. A readable combined scenario or separate diagrams for branches can both be valid. [GOM] pp. 27, 133, 148, 185.

![Sequence notation, Gomaa Fig 2.6](../../../../../uml-grading-reference/images/seq-gomaa-fig2-6.png)

![Sequence with alt, Gomaa Fig 9.10](../../../../../uml-grading-reference/images/seq-gomaa-fig9-10-alt.png)

![SWD slide Ch02 S8](../../../../../uml-grading-reference/images/slide-swd-ch02-s8-sequence.png)

## Communication diagram

- CM-01 MUST — Draw participating objects as boxes linked by lines, with a labeled message arrow beside a link in the send direction. [GOM] fig. 2.5 p. 18, [OMG] §17.9 p. 600.
- CM-02 MUST — Number messages to show order in a scenario-level diagram. See CM-05 and CM-07 for the exceptions. [GOM] pp. 18, 133, 135, [OMG] §17.9.1.3 p. 600.
- CM-03 COURSE — COMET allows Dewey numbers such as A1.1.1. The prefix identifying the use case is optional. [GOM] pp. 137–138.
- CM-04 COURSE — Use markers such as `3*` for repetition, `4[x < n]` for a guard, `1.4A[Error]` for an alternative and `2.8a` for a concurrent message, as applicable. [GOM] pp. 18, 137–138, 181.
- CM-05 MAY — An integrated communication diagram combines use cases and their alternatives. Its messages need not be numbered. [GOM] pp. 213–214, SWD Ch13 S7–9.
- CM-06 COURSE — In Gomaa's concurrent communication notation, active objects have double vertical sides. An async arrow is open, a sync arrow is filled, and a reply is dashed and open. [GOM] figs. 2.11–2.12 pp. 21–23, SWD Ch02 S11.
- CM-07 MAY — A generic subsystem communication diagram does not require message numbering. [GOM] p. 197.

![Communication notation, Gomaa Fig 2.5](../../../../../uml-grading-reference/images/comm-gomaa-fig2-5.png)

![Communication diagram, Gomaa Fig 9.2](../../../../../uml-grading-reference/images/comm-gomaa-fig9-2.png)

![Concurrent communication, Gomaa Fig 2.12](../../../../../uml-grading-reference/images/concomm-gomaa-fig2-12.png)

![SWD slide Ch09 S5](../../../../../uml-grading-reference/images/slide-swd-ch09-s5-communication.png)

## State machine diagram in UML (SWD392)

- SM-01 MUST — Draw a named state as a rounded rectangle. [OMG] §14.2.4.4 p. 319, [GOM] p. 19.
- SM-02 MUST for the initial pseudostate — Use a filled dot, at most one per region, with one outgoing transition without a trigger or guard. [OMG] §§14.2.3.7, 14.5.8.6 pp. 312, 354, [GOM] p. 19.
- SM-03 MAY — A final state uses a bull's-eye. If shown, it has no outgoing transition. [OMG] §§14.2.4.5, 14.5.2.5 pp. 327, 346, [GOM] p. 19.
- SM-04 MUST when labeled — A transition label follows `trigger [guard] / effect`. Each part may be omitted when inapplicable. [OMG] §14.2.4.8 p. 331, [GOM] pp. 19–20, 157, SWD Ch02 S9.
- SM-05 MAY — Place `entry / action` and `exit / action` within the state. [GOM] pp. 20, 160–162.
- SM-06 MAY — A composite state can show substates inside its rounded rectangle, or hide them in a black-box view. [GOM] p. 163.
- SM-07 MAY — Separate orthogonal regions with dashed lines. [GOM] pp. 20, 165.
- SM-08 MAY — Use a diamond for a choice pseudostate. [OMG] §14.2.4.6 p. 329.
- SM-09 MAY — Use `after (elapsed time)` for time-triggered transitions. [GOM] p. 156.
- SM-10 MAY — Omission of a final state is permitted when the rubric does not require one. [GOM] p. 19, SWD Ch09–11 S19 fig. 10.2.
- SM-11 REVIEW — Externally observable states are a modeling-quality guideline when relevant to the task. [GOM] p. 168.
- SM-12 TASK — For the SWD392 PE, show the named entity's main states and the event-driven transitions requested by the assignment. SWD392 PE part 1.4.

![Statechart notation, Gomaa Fig 2.7](../../../../../uml-grading-reference/images/sm-gomaa-fig2-7.png)

![Orthogonal regions, Gomaa Fig 2.8](../../../../../uml-grading-reference/images/sm-gomaa-fig2-8-orthogonal.png)

![SWD slide Ch02 S9](../../../../../uml-grading-reference/images/slide-swd-ch02-s9-statemachine.png)

![Statechart without final state, SWD slide Ch10 S19](../../../../../uml-grading-reference/images/slide-swd-ch10-s19-statechart-no-final.png)

## State-transition diagram and state table in the Wiegers style (SWR302)

- STD-01 COURSE — Use rectangles or circles for states and use the chosen shape consistently. [WIE] p. 232.
- STD-02 COURSE — Draw transitions as arrows between states. [WIE] p. 232.
- STD-03 COURSE — Label each transition with its event or condition. A system response may accompany the label. [WIE] p. 232.
- STD-04 COURSE — Termination states have incoming arrows only. [WIE] p. 232.
- STD-05 MAY — An initial node is optional. [WIE] fig. 12-3 p. 233, SWR Ch12 S15.
- STD-06 TASK — Use a state-by-state matrix of permitted transitions and events for a state table. A row with no outgoing transition denotes termination. [WIE] fig. 12-4 pp. 234–235.
- STD-07 MAY — Accept a UML state machine for a state diagram when the task permits either notation. Apply UML-specific checks to the UML view. [WIE] p. 232, original SKILL.md Appendix B.

![State-transition diagram, Wiegers Fig 12.3](../../../../../uml-grading-reference/images/std-wiegers-fig12-3.png)

![State table, Wiegers Fig 12.4](../../../../../uml-grading-reference/images/statetable-wiegers-fig12-4.png)

## UML activity diagram

- AC-01 MAY — An initial node is a filled dot. An activity can have multiple initial nodes. [OMG] §§15.3.3.1, 15.3.4.1 pp. 387, 391.
- AC-02 MUST when shown — Draw an activity final node as a bull's-eye. [OMG] §15.3.4.1 p. 391.
- AC-03 MUST when shown — Draw decisions and merges as diamonds. Write guards in brackets on the applicable outgoing edges. [OMG] §15.3.4.3 pp. 380, 392.
- AC-04 MUST when shown — A fork or join uses a bar. A fork has one incoming edge. [OMG] §15.3.4.2 p. 391.
- AC-05 MUST when shown — Draw an object node as a rectangle. [OMG] §15.4.4.1 p. 399.
- AC-06 MUST when shown — For swimlane notation, show the named partition between parallel boundaries. Nodes within it belong to that partition. [OMG] §15.6.4.1 pp. 407–408.
- AC-07 COURSE — Map actions to steps and decisions to alternative flows. A branch can loop or rejoin the main flow. A composite action can expand into a child diagram for an include or extend. [GOM] fig. 6.13 pp. 89–91, SWD Ch06 S19–20, [WIE] fig. 8-4 pp. 153–154.

![Activity diagram for a use case, Gomaa Fig 6.13](../../../../../uml-grading-reference/images/activity-gomaa-fig6-13.png)

![Activity diagram, Wiegers Fig 8.4](../../../../../uml-grading-reference/images/activity-wiegers-fig8-4.png)

![SWD slide Ch06 S19](../../../../../uml-grading-reference/images/slide-swd-ch06-s19-activity.png)

## Swimlane diagram in the Wiegers style (SWR302)

- SW-01 COURSE — Draw a processing step as a rectangle. [WIE] p. 230, SWR Ch12 S12–13.
- SW-02 COURSE — Use arrows for transitions between steps. [WIE] p. 230.
- SW-03 COURSE — Draw a decision as a diamond and label each outgoing option. [WIE] p. 230.
- SW-04 COURSE — Divide the flow into horizontal or vertical lanes for the roles, departments or systems doing the work. [WIE] fig. 12-2 pp. 230–231.
- SW-05 MAY — Initial and final nodes are optional in this flowchart notation. [WIE] fig. 12-2 p. 231.

![Swimlane diagram, Wiegers Fig 12.2](../../../../../uml-grading-reference/images/swimlane-wiegers-fig12-2.png)

## Dialog map, decision table/tree and event-response table

Use these only when the task requests them (SWR Ch12 S17). These models have no rule IDs in the original skill.

- TASK — A dialog map uses rectangles for screens or dialogs and labeled arrows for navigation. A dot marks entry and a bull's-eye marks exit. Omit generic actions such as Help and Back. [WIE] fig. 12-5 pp. 235–237.
- TASK — A decision table lists conditions and actions for each combination. A dash indicates that a condition does not affect the result. [WIE] fig. 12-6 p. 239.
- TASK — A decision tree presents the same kinds of conditions and actions as branches. [WIE] fig. 12-7 p. 240.
- TASK — An event-response table records ID, event, current system state and response. It may include business, temporal and signal events. [WIE] pp. 240–242.

![Dialog map, Wiegers Fig 12.5](../../../../../uml-grading-reference/images/dialogmap-wiegers-fig12-5.png)

![Decision table, Wiegers Fig 12.6](../../../../../uml-grading-reference/images/decisiontable-wiegers-fig12-6.png)

![Decision tree, Wiegers Fig 12.7](../../../../../uml-grading-reference/images/decisiontree-wiegers-fig12-7.png)

## Package diagram

- PKG-01 MUST when shown — Draw a package as a tabbed folder. It may show contained elements. [OMG] §12.2.4 p. 248, [GOM] fig. 2.9 p. 21.
- PKG-02 MUST when shown — Draw package dependencies as dashed arrows. Generalization and nested packages are also valid where appropriate. [OMG] §7.7.4 p. 39, [GOM] p. 21.
- PKG-03 COURSE — In COMET, choose an applicable package stereotype such as «system», «subsystem», «use case package» or «layer». [GOM] pp. 21, 90, 218.

![Packages, Gomaa Fig 2.9](../../../../../uml-grading-reference/images/package-gomaa-fig2-9.png)

## Component diagram

- CMP-01 MUST — Draw a component as a classifier rectangle with «component» or an applicable component icon. [OMG] §11.6.4 p. 210.
- CMP-02 MUST when shown — Draw component realization with a dashed line and hollow triangle. [OMG] §11.6.4 p. 211.
- CMP-03 MUST when shown — Draw a port as a small square on the boundary. Provided and required interfaces use the ball and socket respectively. [OMG] pp. 188–189, [GOM] pp. 207, 304.
- CMP-04 COURSE — Connect a required port to a matching provided port in the COMET component view. [GOM] p. 305, SWD Ch17 S9.
- CMP-05 MUST when shown — Assembly can use a ball-and-socket pair. Delegation connects an external port to a compatible port of an internal part. [OMG] pp. 188–191, [GOM] fig. 17.4 p. 306.
- CMP-06 COURSE — COMET names provided ports P… and required ports R…. Its «component» stereotype identifies an independently deployed component, often modeled as an active class. [GOM] pp. 302, 304, 307.

![Components, ports and connectors, Gomaa Fig 17.4](../../../../../uml-grading-reference/images/component-gomaa-fig17-4.png)

## Deployment diagram

- DEP-01 MUST — Draw nodes as three-dimensional boxes and physical connections as paths between them. [OMG] §19.4.4 pp. 658–659, [GOM] p. 23.
- DEP-02 MAY — Network stereotypes such as «local area network» or «wide area network» can describe paths. [GOM] pp. 23–24.
- DEP-03 MAY — A constraint can specify the number of instances, such as {1 node per ATM}. [GOM] pp. 23–24, 197.
- DEP-04 MUST when shown — Draw a communication path between nodes as an association. [OMG] §19.4.4 p. 659.

![Deployment, Gomaa Fig 2.13](../../../../../uml-grading-reference/images/deployment-gomaa-fig2-13.png)

## Design pattern class diagrams (SWD392 PE part 3)

- TASK — Follow the code and requested content. Identify the pattern and family, retain the given participant names and roles, and show the characteristic relationships and any requested use scenario. Examples include a Decorator holding a Component, a Subject holding Observers and a Context holding a Strategy. SWD392 PE part 3, SWD Design Pattern S19, S30, S48, S65, S80.
- REVIEW — Some slide illustrations use older OMT. For UML, use CL-16 for an implementation and CL-20 to interpret a filled dot. Leave the grading of a copied OMT arrow or dot to the lecturer where the rubric gives no explicit rule. [OMG] §§7.7.4, 11.5.4 pp. 39, 202, original SKILL.md §21 and Appendix B.

![Decorator, SWD design pattern slide S48](../../../../../uml-grading-reference/images/slide-swd-dp-s48-decorator.png)

![Observer, slide S65](../../../../../uml-grading-reference/images/slide-swd-dp-s65-observer.png)

![Strategy, slide S80](../../../../../uml-grading-reference/images/slide-swd-dp-s80-strategy.png)

![Factory Method, slide S30](../../../../../uml-grading-reference/images/slide-swd-dp-s30-factory-method.png)

![Abstract Factory, slide S19](../../../../../uml-grading-reference/images/slide-swd-dp-s19-abstract-factory.png)

## Cross-diagram consistency

Apply the applicable checks when the task asks for one answer to be based on another. Accept equivalent names and look for missing or contradictory elements.

- X-01 TASK — Use-case actors match context-diagram external entities, with a common scope. [WIE] p. 148, SWR302 PE.
- X-02 TASK — Event-list events have external sources that correspond to the context diagram. [WIE] p. 96.
- X-03 TASK — Relevant context/DFD data and stores trace to ERD entities and data dictionary entries. [WIE] pp. 227, 245–246, 251.
- X-04 TASK — Cross-check where each ERD entity is created, read, updated and deleted, using the use cases and CRUD matrix. [WIE] pp. 251–252.
- X-05 TASK — Inputs and outputs of swimlane steps match the corresponding DFD processes. [WIE] p. 231.
- X-06 TASK — Each interaction realizes a use-case scenario and contains its participating objects. [GOM] pp. 133, 135.
- X-07 TASK — Match statechart events to messages received by the control object and actions to messages it sends. [GOM] pp. 178, 181.
- X-08 TASK — Match sequence lifelines and operations to the design class diagram for the requested feature. SWD392 PE part 2.
- X-09 TASK — Tie the statechart states to the named entity in the ERD or class model. SWD392 PE part 1.4.
- Anchor the evidence in the graded item's own part and name the element it was compared with in the other part.

[OMG]: https://www.omg.org/spec/UML/2.5.1/PDF
[GOM]: https://doi.org/10.1017/CBO9780511779183
[WIE]: https://www.microsoftpressstore.com/store/software-requirements-9780735679665
[Draw.io XML notes]: ../../../../../uml-grading-reference/drawio-xml-format.md
