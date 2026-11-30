# UML and requirements diagram grading guide v0.1.0 (draft, not yet approved by lecturers)

Trusted reference for grading SWR302 (Software Requirements) and SWD392 (Software Design) diagrams. Sources:
OMG UML 2.5.1 formal/2017-12-05 (cited "OMG §clause p.page"), Gomaa, Software Modeling and Design, 2011 ("GOM p."),
Wiegers & Beatty, Software Requirements 3rd ed., 2013 ("WIE p."), course slides.

## How to use this guide

1. The rubric decides what earns points. This guide only decides whether a drawn notation is valid, which notation a
   course expects, and which differences must not lose points. Never add a criterion the rubric does not state.
2. Precedence: assignment and rubric > course convention (slides, Gomaa for SWD392, Wiegers for SWR302, including
   non-UML notations) > OMG UML 2.5.1 for whether a UML notation is valid.
3. Rule levels:
   - MUST: a violation is a notation error when the rubric item assesses that notation.
   - MAY: optional or alternative notation. Never deduct for it unless the rubric or assignment explicitly requires
     that element; then grade that requirement as written.
   - COURSE: course convention. Apply it only to the course it belongs to. If the course is unclear, accept either
     convention.
   - TASK: apply only when the assignment asks for it.
   - REVIEW: lecturers have not decided. Do not deduct; mention it in feedback if relevant.
4. When a score relies on a rule, name its ID in reason (for example "UC-05").
5. Penalize one root cause once, under the rubric item it belongs to.
6. Accept equivalent names, layouts and valid alternative solutions. Examples in books and slides show one valid
   drawing, not the only one.
7. If evidence is missing because of the summary (an end 'không gắn hình', '(nhãn bị cắt)', '…(đã cắt)', an
   unrecognized shape, or a diagram pasted as an image), do not deduct; set requiresReview when the item depends on
   it.

## Reading the diagram summary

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

## Use case diagram (OMG §18; GOM p.15; WIE p.148-156)

- UC-01 MUST: a use case is an ellipse with its name inside or below. OMG §18.1.4 p.641.
- UC-02 MAY in UML, COURSE in SWR302: a system boundary rectangle with a name, use cases inside, actors outside.
  OMG §18.1.4 p.641 says "may be shown".
- UC-03 MAY: an actor may be a stick figure, a rectangle with «actor», or an icon. The actor must have a name.
  OMG §18.1.4 p.642; §18.2.1 p.647.
- UC-04 MUST: an actor connects by binary associations to use cases, components or classes only. No association
  between two actors; generalization between actors is valid. OMG §18.2.1 p.647.
- UC-05 MUST: «include» is a dashed line with an open arrowhead from the base (including) use case to the included use
  case. OMG §18.1.4 p.642.
- UC-06 MUST: «extend» is a dashed line with an open arrowhead from the extending use case to the extended (base) use
  case. OMG §18.1.4 p.642.
- UC-07 MAY: the extend condition and extension point are optional. OMG §18.1.4 p.642; GOM p.86.
- UC-08 MAY: arrowheads on actor–use case associations are allowed. Wiegers draws actor → use case for the primary
  actor and use case → actor for a secondary actor (WIE p.148). Plain lines are also valid.
- UC-10 MUST: two use cases of the same system are never joined by a plain association. Use include, extend or
  generalization. OMG §18.1.3 p.640.
- UC-12 COURSE: use case names are verb + object (SWR slides ch.8).
- UC-13 COURSE: the primary actor initiates the use case; a secondary actor participates (GOM p.80; WIE p.148).
- An arrowhead of a different shape on a dashed «include»/«extend» (for example the Draw.io default arrow): REVIEW, do
  not deduct.

## Use case specification (WIE p.149-153; GOM p.80; SWR slides ch.8)

- UCS MUST: an ID and a goal-stating name; a short description; a primary actor (and secondary actors if any); a
  trigger, which is not a precondition; preconditions the system can check; postconditions after success; numbered
  normal flow steps saying who acts.
- UCS MUST: an alternative flow names the step it branches from. Exceptions say how errors are handled.
- UCS MAY: priority, frequency, business rule IDs, assumptions and open issues. Wiegers numbering (4.0, 4.1, 4.0.E1)
  is optional.
- The specification must match the diagram: same use case name, primary actor and secondary actors.

## Context diagram, Wiegers / DFD style (SWR302; WIE p.92-93, 227)

- CTX-01 COURSE: the whole system is one circle. No internal processes, objects or data are shown.
- CTX-02 COURSE: external entities (user classes, organizations, other systems, devices) are rectangles.
- CTX-03 COURSE: every flow is a labelled arrow between the system and an external entity (data, control or
  material).
- CTX-04 COURSE: no data stores and no sub-processes on a context diagram.
- Entities outside the scope must not appear.
- Not UML. Do not grade it as a UML class or use case diagram.
- A COMET context class diagram (next section) is a different notation. Accept it only if the assignment allows.
  Otherwise REVIEW.

## Data flow diagram (SWR302; WIE p.227-229)

- DFD-01 COURSE: processes are bubbles; external entities are rectangles; data stores are two parallel lines; flows
  are arrows.
- DFD-03 COURSE: no direct process-to-process flow, no store-to-store flow, and no entity–store flow; flows pass
  through a process.
- DFD-09 COURSE: each child diagram is balanced with its parent.
- REVIEW, do not deduct: process naming (verb + object), hierarchical numbering, at most 8-10 processes, a bubble
  with only inputs or only outputs.

## Context class diagram, COMET (SWD392; GOM p.104-111)

- CCD COURSE: the software system is one aggregate class «software system» (or «system»).
- CCD COURSE: external classes are stereotyped «external user», «external input device», «external output device»,
  «external I/O device», «external system» or «external timer».
- CCD COURSE: associations to the system carry names (Inputs to, Outputs to, Interacts with) and multiplicities.

## Class diagram (OMG §7, §9, §10, §11; GOM p.15-27, 94-131)

- CL-01 MAY: name compartment required; attribute and operation compartments optional. A suppressed compartment means
  nothing is known about it. Never treat it as missing. OMG §9.2.4.1 p.101.
- CL-03 MAY: attribute type, visibility and multiplicity may be hidden. OMG §9.5.4 p.114. Exception, TASK: design
  class diagrams or logical ERD questions that ask for types.
- CL-05: visibility symbols are + - # ~. Showing visibility is optional. OMG §9.5.4 p.113; GOM p.17.
- CL-06 MAY: an abstract class is shown in italics or with {abstract}. OMG §9.2.4.1 p.101.
- CL-07: an interface is a box with «interface» or a ball (lollipop); a required interface is a socket. OMG §10.4.4
  p.172.
- CL-10: association = solid line; an optional open arrowhead shows navigability; a small filled triangle beside
  the name shows reading direction. OMG §11.5.4 p.201-202.
- CL-12 MAY: a missing multiplicity is not a notation error ("no conclusion may be drawn about the multiplicity").
  OMG §11.5.4 p.202. Deduct only as TASK when the assignment asks for multiplicities.
- CL-13/14 MUST: aggregation = hollow diamond at the whole; composition = filled diamond at the whole. A written
  multiplicity at the composite end must be at most 1. OMG §11.5.4 p.202; §9.5.3 p.112.
- CL-15 MUST: generalization = solid line with a hollow triangle at the superclass. OMG §9.2.4.2 p.102.
- CL-16 MUST: realization = dashed line with a hollow triangle at the interface. OMG §7.7.4 p.39.
- CL-17 MUST: dependency = dashed line with an open arrowhead toward the supplier. OMG §7.7.4 p.39.
- CL-18 MUST: an association class is attached to its association by a dashed line. OMG §11.5.4 p.202.
- COURSE (SWD392, only when COMET is asked): stereotypes «entity», «boundary» (or «user interaction», «proxy»,
  «input», «output»), «control» (or «coordinator», «state dependent control», «timer»), «business logic»,
  «algorithm», «service» (GOM p.116). Labels and USDP icons are both valid (GOM p.24-25). The UML standard
  profile has no «control» or «boundary» (OMG §22.3 p.680).
- Analysis (domain) class models may omit operations. Design class models (Controller/Service/Repository) show
  operations. Use the level the assignment asks for.

## ERD (not UML; WIE p.245-252)

- ERD-01 COURSE: Chen notation or crow's foot (James Martin) are both accepted; a UML class diagram used as a data
  model is also accepted. One diagram uses one notation consistently. WIE p.246-248.
- ERD-02 MUST: entities are rectangles named with singular nouns.
- ERD-03 (Chen): relationships are diamonds joining entities, named neutrally, with cardinality 1 / M or a number on
  the lines.
- ERD-05 (crow's foot): the relationship name sits on the line; bar = one, crow's foot = many, circle = zero.
- ERD-08 TASK (SWD392): a logical ERD shows primary keys, foreign keys and basic data types. Accept PK/FK labels,
  underlines or key icons.
- ERD-09 TASK (SWR302): entities trace to the context diagram and use cases when the assignment says "based on".

## Sequence diagram (OMG §17; GOM p.19, 132-149, 178-187)

- SQ-01 MUST: a lifeline is a head box with a vertical (often dashed) line. Time runs downward; spacing has no
  meaning.
- SQ-03 MUST: a synchronous call is a solid line with a filled arrowhead.
- SQ-04 MUST: an asynchronous message is a solid line with an open arrowhead.
- SQ-05 MAY: a reply is a dashed line with an open OR filled arrowhead; its label may be omitted. OMG §17.4.4
  p.577-578.
- SQ-06 MUST: a create message is a dashed line with an open arrowhead.
- SQ-07 MAY: an X marks destruction.
- SQ-08 MAY: activation bars are optional.
- SQ-09 MUST: alt = frame with operands separated by dashed lines, each with a [guard]; at most one operand runs.
  OMG §17.6.3.7 p.583.
- SQ-10: opt = zero or one run; loop = repetition; break = ends the enclosing fragment; par = parallel;
  ref = interaction use. OMG §17.6.3 p.583-584; §17.7.4.1 p.591.
- SQ-11 MAY: message sequence numbers (1:, A1.1) are optional on sequence diagrams (GOM p.136, 148).
- MAY: at analysis level all messages may be simple messages without the sync/async distinction (GOM p.27, 148).
- TASK (SWD392 REST function): authentication and authorization happen before the business call, and the invalid
  branch returns an error and stops. Equivalent names are accepted (JWT filter, AuthService, middleware, 401/403).
  Lifelines and operations match the Controller/Service/Repository classes of the same assignment.

## Communication diagram (OMG §17.9; GOM p.18, 133-138, 213-214)

- CM-01 MUST: objects are boxes joined by links; messages are labelled arrows beside the links.
- CM-02 MUST: messages are numbered to show order. Dewey numbering A1, A1.1 is the COMET convention. Iteration is
  written 3*; conditions are written 4[x<n].
- CM-04: alternatives use 1.4A[Error]; concurrent messages use 2.8a.
- CM-05 MAY: integrated and subsystem communication diagrams (SWD392 ch.12-13) do not need sequence numbers.
- CM-06: active objects have double vertical side lines.

## State machine diagram, UML statechart (SWD392; OMG §14; GOM p.19-20, 151-176)

- SM-01 MUST: a state is a rounded rectangle with a name. OMG §14.2.4.4 p.319.
- SM-02 MUST: at most one initial pseudostate (small filled circle) per region. Its outgoing transition has no
  trigger and no guard. OMG §14.2.3.7 p.312; §14.5.8.6 p.354.
- SM-03 MAY: a final state (bull's-eye) is optional (GOM p.19; the SWD392 slide example has none). If drawn, it has
  no outgoing transition (OMG §14.5.2.5 p.346).
- SM-04 MUST: a transition label is event [guard] / action; each part is optional. OMG §14.2.4.8 p.331.
- SM-05..09 MAY: entry/exit actions, composite states, orthogonal regions separated by dashed lines, choice diamonds,
  after(...) timer events.
- TASK (SWD392 PE): list the main states of the named entity and draw the transitions with the events the
  assignment describes.

## State-transition diagram, Wiegers (SWR302; WIE p.232-235)

- STD-01 COURSE: states are rectangles or circles, used consistently.
- STD-02/03 COURSE: transitions are arrows labelled with the triggering event or condition.
- STD-04 COURSE: termination states have incoming arrows only.
- STD-05 MAY: no initial node is required.
- STD-07 MAY: a UML statechart is also accepted. Do not apply SM-01/SM-02 to SWR302 work unless the assignment asks
  for UML.
- A state table is a state × state matrix of valid transitions and events.

## Activity diagram (SWD392; OMG §15; GOM p.89-91)

- AC-01 MAY: several initial nodes are allowed. OMG §15.3.3.1 p.387.
- AC-02 MUST: the activity final node is a bull's-eye.
- AC-03 MUST: decision and merge are diamonds, with guards in [ ] on the outgoing edges.
- AC-04 MUST: fork and join are a line segment; a fork has one incoming edge.
- AC-06: swimlanes are activity partitions. OMG §15.6.4.1 p.407-408.
- For a use case, activity nodes are steps and decision nodes branch to alternative flows (GOM p.89-91).

## Swimlane diagram, Wiegers (SWR302; WIE p.230-231)

- SW COURSE: a flowchart variant. Steps are rectangles; arrows connect steps; decisions are diamonds with a label on
  every outgoing branch; lanes are roles, departments or systems.
- MAY: no initial or final node is required. Do not apply UML activity rules to SWR302 swimlanes.

## Package, component and deployment (SWD392; OMG §12, §11.6, §19; GOM p.21-24, 300-316)

- PKG MUST: a package is a folder shape with a tab; dependencies between packages are dashed arrows.
- CMP MUST: a component is a box with «component» or a component icon.
- CMP MUST: a connector joins the required port (socket) of one component to the provided port (ball) of another,
  and the interfaces must match.
- CMP COURSE: COMET names ports P… (provided) and R… (required).
- DEP MUST: nodes are cubes joined by communication paths.
- DEP MAY: network stereotypes such as «local area network» and constraints such as {1 node per ATM}.

## Design pattern class diagrams (SWD392 PE part 3)

- Grade with UML 2.5.1 notation. The slides copy GoF figures drawn in the older OMT notation.
- Required content:
  - the participant roles with the names used in the given code;
  - correct generalization or realization direction ("implements" should be realization, dashed with a hollow
    triangle);
  - the characteristic link: Decorator holds a Component, Observer's Subject holds its Observers, Strategy's
    Context holds a Strategy.
- REVIEW, do not deduct: solid generalization used for an interface, or an OMT filled dot used to mean "many".

## Cross-diagram consistency (only when the assignment says one answer is "based on" another)

- X-01: actors match the external entities of the context diagram (WIE p.148).
- X-03: the data on the context diagram or DFD appears as entities in the ERD (WIE p.227, 245-246).
- X-06: interaction diagrams realize the use case scenarios and contain only participating objects (GOM p.133).
- X-08: sequence lifelines and operations match the design class diagram.
- X-09: statechart states belong to the entity the assignment names.
- Accept equivalent names across diagrams. Deduct only for an element that is missing or a clear contradiction.
- Anchor the evidence in the graded item's own part and name the element it was compared with in the other part.
