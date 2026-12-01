# Cấu trúc XML draw.io và các nét vẽ được — tài liệu cho bộ chấm sơ đồ

> **Mục đích:** biết chính xác draw.io lưu hình, đường nối, đầu mũi tên, nét đứt và nhãn như thế nào trong XML, để bộ chấm đọc đúng ý nghĩa sơ đồ mà không đoán.
>
> **Căn cứ:**
> - Mã nguồn draw.io: nhánh `dev`, commit `44dc33f` ngày 2026-11-25; thư viện mxGraph đi kèm là bản `mxClient` 32.7.7.
> - Tài liệu định dạng file chính thức của draw.io.
> - Thống kê trên các file `.drawio` có thật (mục 10).
>
> **Ngày tổng hợp:** 2026-11-30. Đối chiếu với parser của repo ngày 2026-12-01.
>
> **Cách đọc nhãn mức độ:**
> - **[Đã xác minh]**: đọc trực tiếp trong mã nguồn hoặc tài liệu, có trích ở mục 12.
> - **[Quan sát]**: rút ra từ file mẫu.
> - **[Chưa kiểm]**: suy luận, cần thử trên file thật.

---

## 0. Mười điều bộ chấm phải biết

1. **Hướng ngữ nghĩa nằm ở đầu mũi tên, không nằm ở `source → target`.**
   - `endArrow` vẽ ở đầu **target**, `startArrow` vẽ ở đầu **source** [Đã xác minh].
   - Ví dụ thoi aggregation: thư viện UML 2.5 đặt ở `startArrow`, thư viện UML chung đặt ở `endArrow`. Cùng một ý nghĩa nhưng hai cách lưu [Đã xác minh, mục 7].
2. **Không có `endArrow` thì vẫn có mũi tên.** Style mặc định của cạnh là `endArrow=classic` [Đã xác minh: `styles/default.xml`].
   - Muốn một đường không có mũi tên, phải ghi rõ `endArrow=none`.
3. **Không có `endFill` thì đầu mũi tên được tô đặc.** mxGraph chỉ vẽ rỗng khi `endFill=0` [Đã xác minh: `mxConnector`, điều kiện `0 != style[endFill]`].
   - Hệ quả: `endArrow=block` mà thiếu `endFill=0` là **tam giác đặc**, không phải ký hiệu generalization.
4. **`dashed=1` là nét đứt.** `dashPattern` chỉ đổi kiểu gạch, và chỉ có tác dụng khi đã `dashed=1` [Đã xác minh: tên style trong `mxConstants`].
5. **Nhãn của cạnh có hai dạng:**
   - nằm trong thuộc tính `value` của cạnh;
   - là một `mxCell` vertex con có `parent` = id cạnh, với `x` tương đối từ −1 (đầu nguồn) qua 0 (giữa) tới 1 (đầu đích).

   Multiplicity và role name thường ở dạng thứ hai [Đã xác minh: `mxGeometry`, mẫu Association trong `Sidebar.js`].
6. **Cạnh có thể không gắn vào hình.** Khi đó thiếu `source`/`target` và có `mxPoint as="sourcePoint"`/`"targetPoint"`. Không được đoán đầu hở nối với hình nào [Đã xác minh: `mxGeometry`; Quan sát: tài liệu của nhóm có 30 cạnh thiếu source, 33 cạnh thiếu target].
7. **Thư viện UML của draw.io không có mẫu include/extend riêng.** Sinh viên thường dùng mẫu *Dependency* (`endArrow=open;dashed=1`, nhãn "Use") rồi sửa nhãn, hoặc tự chỉnh style [Đã xác minh: `Sidebar.js` `addUmlPalette`].
8. **Một số "đường" là hình (vertex), không phải cạnh**, nên không có `source`/`target`:
   - `shape=line` (vạch ngăn trong class, thanh fork/join);
   - mũi tên khối `flexArrow`, `shape=arrow`;
   - `text` đặt gần cạnh.
9. **Một file có thể có nhiều trang, và trang có thể bị nén.** Trang nén phải giải mã theo thứ tự Base64 → raw DEFLATE → URL-decode [Đã xác minh: tài liệu file format].
10. **`edgeStyle` chỉ là cách định tuyến đường** (gấp khúc, cong, ER). Nó **không mang nghĩa UML**, nên không dùng để chấm.

---

## 1. Cấu trúc tệp

```xml
<mxfile ...>                                 <!-- gốc; có thể có thuộc tính compressed -->
  <diagram id="..." name="Trang 1">         <!-- mỗi trang một <diagram> -->
    <mxGraphModel ...>                       <!-- hoặc chuỗi nén trong text của <diagram> -->
      <root>
        <mxCell id="0"/>                     <!-- gốc của cây cell -->
        <mxCell id="1" parent="0"/>          <!-- layer mặc định -->
        <mxCell id="a" value="Customer" style="shape=umlActor;..." vertex="1" parent="1">
          <mxGeometry x="40" y="80" width="30" height="60" as="geometry"/>
        </mxCell>
        <mxCell id="e1" value="" style="endArrow=open;dashed=1;html=1;" edge="1"
                parent="1" source="u1" target="u2">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

| Thành phần | Ý nghĩa với bộ chấm | Mức |
|---|---|---|
| `<diagram>` | Mỗi trang là một sơ đồ độc lập. Chấm theo trang, hoặc theo trang mà đề chỉ định | Đã xác minh |
| Trang nén | Thứ tự giải: Base64 → raw DEFLATE (RFC 1951) → URL-decode | Đã xác minh |
| `id="0"`, `id="1"` | Gốc và layer mặc định. **Mọi cell có `parent` là `0` đều là layer**; người dùng có thể thêm layer | Đã xác minh |
| `vertex="1"` | Hình (lớp, use case, actor, state, nhãn tự do…) | Đã xác minh |
| `edge="1"` | Đường nối | Đã xác minh |
| `parent` | Hình chứa. Tọa độ của con **tính theo hình cha**, không phải tọa độ trang | Đã xác minh |
| `value` | Nhãn hiển thị; thường là HTML khi style có `html=1` | Đã xác minh |
| `<UserObject>` / `<object>` | Bọc ngoài `mxCell` để thêm thuộc tính riêng. Khi đó **id và nhãn nằm ở thẻ bọc** (`label=`), không nằm trong `mxCell` | Đã xác minh (repo đã xử lý trong `DiagramXml.listCells`) |
| `connectable="0"` | Cell không nối được, ví dụ nhãn của cạnh | Đã xác minh |

---

## 2. Chuỗi `style`

- **Dạng:** chuỗi `key=value;` nối nhau, ví dụ `endArrow=block;endFill=0;html=1;`.
- **Token đầu không có dấu `=`** là tên style có sẵn hoặc alias của shape: `ellipse`, `rhombus`, `swimlane`, `text`, `line`, `edgeLabel`.
- **Khóa `shape=`** chỉ rõ hình, ví dụ `shape=umlActor`, `shape=umlLifeline`.
- **Giá trị không ghi thì lấy mặc định của theme** [Đã xác minh `styles/default.xml`]:

| Theme | Giá trị quan trọng |
|---|---|
| `defaultEdge` | `shape=connector`, **`endArrow=classic`**, `fontSize=11`, `labelBackgroundColor=default` |
| `defaultVertex` | Hình chữ nhật |
| `edgeLabel` | Kế thừa `text`, có nền nhãn |

- **Parser áp mặc định trước khi tạo bản tóm tắt.** Thiếu `endArrow` thì coi là `classic`; thiếu `startArrow` thì coi là `none`.

---

## 3. Hình (vertex) thường gặp trong UML/ERD

Lấy từ thư viện UML chung (`Sidebar.js addUmlPalette`), UML 2.5 (`Sidebar-UML25.js`), ER (`Sidebar-ER.js`), DFD (`Sidebar-DFD.js`) [Đã xác minh].

| Phần tử | Style trong thư viện draw.io | Ghi chú cho chấm |
|---|---|---|
| Actor | `shape=umlActor;verticalLabelPosition=bottom;...` | Actor có thể vẽ bằng hình khác (hình chữ nhật «actor»), nên đừng chỉ dựa vào shape |
| Use case | `ellipse;whiteSpace=wrap;html=1;` | `ellipse` cũng dùng cho state cũ, entity Chen… Cần ngữ cảnh |
| Khung hệ thống / frame | Hình chữ nhật thường; hoặc `shape=umlFrame` | Use case **thường không phải con** của khung; phải xét theo tọa độ |
| Class | `swimlane;fontStyle=1;childLayout=stackLayout;...`, con là các `text` (thuộc tính, operation) và `line` (vạch ngăn) | Ngăn thuộc tính/operation là **các cell con**, không phải một nhãn |
| Class một ô HTML | `html=1;whiteSpace=wrap;` với `value` chứa `<p>`, `<hr>` | Cả lớp nằm trong **một** nhãn HTML. Parser dùng `<hr>` để phân cách ngăn, bỏ thẻ HTML và đánh dấu khi nhãn vượt 1.000 ký tự |
| Interface | Mục *Interface* (hộp, nhãn «interface»); `shape=providedRequiredInterface`; `shape=requiredInterface` | Lollipop và socket là shape riêng |
| Package | `shape=folder;tabWidth=40;tabHeight=14;tabPosition=left;` | |
| Component, module | `shape=component` / `shape=module` | |
| Boundary / Entity / Control (icon USDP) | `shape=umlBoundary` / `ellipse;shape=umlEntity` / `ellipse;shape=umlControl` | Tương ứng stereotype COMET dạng icon |
| Lifeline | `shape=umlLifeline;perimeter=lifelinePerimeter;container=1;` | Lifeline là **container**; activation bar có thể là **con** của lifeline |
| Activation bar | `perimeter=orthogonalPerimeter;targetShapes=umlLifeline;` | Message có thể nối vào activation bar. Nếu thanh không có nhãn, parser dùng nhãn của tổ tiên gần nhất có nhãn |
| Hủy đối tượng | `shape=umlDestroy` | |
| Initial / final | `ellipse;shape=startState;` / `ellipse;shape=endState;` | |
| Decision / choice | `rhombus;...` | Hình thoi còn dùng cho relationship ERD (Chen) |
| Fork/join | `shape=line;strokeWidth=6;` | **Vertex**, không phải edge |
| Composite state | `swimlane;...childLayout=stackLayout;` | |
| Bảng ERD | `shape=table` hoặc `childLayout=tableLayout`; associative entity: `shape=associativeEntity` | |
| DFD | `ellipse` (process), `shape=partialRectangle` (data store hai vạch), hình chữ nhật (external entity); cạnh mẫu `endArrow=classic` | Bản xác minh chỉ có danh sách shape; chưa vẽ thử |

---

## 4. Cạnh (edge): giải phẫu

| Thuộc tính / phần tử | Ý nghĩa | Mức |
|---|---|---|
| `source`, `target` | id của cell ở hai đầu. **Chỉ là chiều kéo chuột**, không phải hướng UML | Đã xác minh |
| `<mxPoint as="sourcePoint">`, `as="targetPoint"` | Tọa độ đầu cạnh khi đầu đó **không gắn** vào hình | Đã xác minh |
| `<Array as="points">` | Các điểm gấp khúc (waypoint); không có ý nghĩa ngữ nghĩa | Đã xác minh |
| `exitX/exitY`, `entryX/entryY` | Cạnh rời/đến hình tại điểm nào trên viền; không có ý nghĩa ngữ nghĩa | Quan sát (883 cạnh có) |
| `value` của cạnh | Nhãn chính (tên association, «include», tên message, nhãn transition `event [guard] / action`) | Đã xác minh |
| Nhãn con | `mxCell vertex="1" parent="<id cạnh>"`, style thường bắt đầu bằng `edgeLabel`, `mxGeometry relative="1"`. **`x` trong [−1; 1]: −1 là đầu nguồn, 0 là giữa, 1 là đầu đích**; `y` là độ lệch vuông góc tính bằng pixel; `<mxPoint as="offset">` là độ lệch thêm | Đã xác minh (`mxGeometry`; mẫu *Association 1*: nhãn 'parent' ở x=−1, 'child' ở x=1) |
| Đầu cạnh nối vào nhãn hay vào cạnh khác | Chưa thấy trong mẫu; nếu `source`/`target` trỏ tới một edge thì phải xử lý riêng | Chưa kiểm |

**Cách đọc multiplicity ở đúng đầu:**
1. Gom nhãn con theo `x`.
2. `x ≤ −0,6`: gán cho phía **source**.
3. `x ≥ 0,6`: gán cho phía **target**.
4. Còn lại: nhãn giữa.

Parser hiện dùng ngưỡng 0,6 cho nhãn con có `mxGeometry relative="1"`. Nhãn thiếu hoặc có tọa độ không đọc được được xếp vào phần giữa. Trong mẫu khảo sát có 93 nhãn ở −1, 87 ở 1 và 6 ở giữa.

---

## 5. Nét thân đường

| Style | Hiệu ứng | Nghĩa khi chấm | Mức |
|---|---|---|---|
| (mặc định) | Nét liền | Association, generalization, message sync/async, transition… | Đã xác minh |
| `dashed=1` | Nét đứt | Dependency, include, extend, realization, reply, create, nối association class | Đã xác minh |
| `dashPattern=…` | Đổi kiểu gạch (chỉ tác dụng khi `dashed=1`) | Vẫn là nét đứt | Đã xác minh tên khóa; Quan sát 30 cạnh |
| `strokeWidth=…` | Độ dày | Không mang nghĩa UML | Đã xác minh |
| `shape=link` | Đường đôi | Không phải ký pháp UML chuẩn; cần review | Chưa kiểm hiển thị |
| `shape=flexArrow`, `shape=arrow`, mũi tên côn | Mũi tên khối (hình) | Không phải ký pháp UML; thường là trang trí | Đã xác minh (Format.js) |
| `curved=1`, `rounded=1` | Bo cong | Không mang nghĩa | Đã xác minh |
| `edgeStyle=` (`orthogonalEdgeStyle`, `elbowEdgeStyle`, `entityRelationEdgeStyle`, `segmentEdgeStyle`, `loopEdgeStyle`, `sideToSideEdgeStyle`, `topToBottomEdgeStyle`…) | Cách định tuyến đường | **Không** mang nghĩa | Đã xác minh (`mxConstants`) |

---

## 6. Đầu mũi tên (marker)

### 6.1 Quy tắc chung [Đã xác minh]

- `endArrow` vẽ ở đầu **target**; `startArrow` vẽ ở đầu **source**.
- Mặc định: `endArrow=classic`, `startArrow=none`.
- Tô đặc hay rỗng do `endFill`/`startFill`: **chỉ rỗng khi bằng `0`**; thiếu khóa thì đặc.
  - Chỉ có ý nghĩa với marker hỗ trợ tô: `classic`, `classicThin`, `block`, `blockThin`, `async`, `oval`, `diamond`, `diamondThin`, `doubleBlock`, `circle`.
- `endSize`/`startSize` là kích thước (mặc định 6); không mang nghĩa.

### 6.2 Danh sách marker trong menu Format của draw.io

Lấy theo thứ tự trong `Format.js`. `[tên, fill]` là các biến thể giao diện cho chọn.

| Tên `endArrow`/`startArrow` | Biến thể | Hình dạng | Dùng trong UML/ERD |
|---|---|---|---|
| `none` | — | Không có đầu | Association không chỉ hướng; đường ERD Chen; nối association class |
| `classic` | đặc / rỗng (`endFill=0`) | Mũi tên nhọn lõm đuôi | Mặc định của draw.io; luồng DFD/context; transition; control flow. Không phải ký hiệu UML chính xác cho generalization |
| `classicThin` | đặc / rỗng | `classic` mảnh hơn | Như trên |
| `open` | — | Hai nét chữ V (mũi tên mở) | Navigability; dependency, include, extend (nét đứt); message async; reply (nét đứt) |
| `openThin` | — | `open` mảnh | Như trên |
| `openAsync` | — | Nửa mũi tên mở | Message bất đồng bộ kiểu cũ |
| `block` | đặc / **rỗng (`endFill=0`)** | Tam giác | **Rỗng: generalization (nét liền), realization (nét đứt).** Đặc: message synchronous; tam giác chiều đọc tên |
| `blockThin` | đặc / rỗng | Tam giác hẹp | Như trên |
| `async` | đặc / rỗng | Nửa tam giác | Message bất đồng bộ |
| `oval` | đặc / rỗng | Chấm tròn | Đặc: chấm ownership (UML), đầu found/lost message; **rỗng: provided interface (ball)** |
| `diamond` | đặc / rỗng | Thoi rộng | Aggregation (rỗng) / composition (đặc) |
| `diamondThin` | đặc / rỗng | Thoi hẹp | **Aggregation (rỗng) / composition (đặc)**: kiểu thư viện UML dùng |
| `box` | — | Ô vuông nhỏ | Hiếm dùng |
| `halfCircle` | — | Nửa vòng tròn | **Required interface (socket)** |
| `dash` | — | Gạch ngang | Hiếm dùng |
| `cross` | — | Dấu X | Đầu của mẫu "Terminate" trong thư viện UML chung. Thư viện UML 2.5 dùng `sysMLx` (không phải `cross`) cho đầu không điều hướng được |
| `circlePlus` | — | Vòng tròn có dấu + | Inner class / containment |
| `circle` | đặc khi ở đầu start | Vòng tròn | Found/lost message |
| `baseDash` | — | Gạch vuông góc ở gốc | Hiếm dùng |
| `ERone` | — | Một gạch | ERD crow's foot: "1" |
| `ERmandOne` | — | Gạch "bắt buộc một" | ERD: "1 Mandatory" |
| `ERmany` | — | Chân chim | ERD: "Many" |
| `ERoneToMany` | — | Gạch + chân chim | ERD: "1 to Many" (một hoặc nhiều) |
| `ERzeroToOne` | — | Vòng tròn + gạch | ERD: "0 to 1" |
| `ERzeroToMany` | — | Vòng tròn + chân chim | ERD: "0 to Many Optional" |
| `doubleBlock` | đặc / rỗng | Hai tam giác chồng | Hiếm dùng |

**Ghi chú:**
- Nghĩa ERD lấy theo tên mục trong thư viện ER (`Sidebar-ER.js`). Hình dạng mô tả theo tên marker; chưa vẽ thử để so.
- Marker có trong mã nhưng không có trong menu: `manyOptional`, `mermaidDiamond`, `mermaidExtension` (Shapes/mxClient), `sysMLx` (thư viện UML 2.5). Parser nhận `sysMLx` dưới tên `dấu X`. Các tên lạ khác được giữ nguyên sau chữ `ký hiệu`. Xem lại nếu rubric phụ thuộc vào việc nhận diện marker.

---

## 7. Cạnh mẫu trong thư viện draw.io

Đây là style sinh viên sẽ có nếu kéo mẫu ra dùng mà không sửa.

### 7.1 Thư viện UML chung (`Sidebar.js`, `addUmlPalette`) [Đã xác minh]

| Mẫu | Style | Nghĩa |
|---|---|---|
| Dependency (nhãn "Use") | `endArrow=open;endSize=12;dashed=1;` | Dependency; **mẫu sinh viên hay sửa thành include/extend** |
| Generalization (nhãn "Extends") | `endArrow=block;endSize=16;endFill=0;` | Generalization. Từ khóa tìm kiếm có "extend" nhưng nghĩa là kế thừa, **không phải** «extend» của use case |
| Implementation | `endArrow=block;dashed=1;endFill=0;endSize=12;` | Realization |
| Association 1 | `endArrow=none;edgeStyle=orthogonalEdgeStyle;`, nhãn con 'parent' (x=−1), 'child' (x=1) | Association hai chiều có role/multiplicity |
| Association 2 | `endArrow=block;startArrow=block;endFill=1;startFill=1;` | Hai đầu tam giác đặc |
| Association 3 | `endArrow=open;endFill=1;endSize=12;` | Association có navigability |
| Aggregation 1 | `startArrow=diamondThin;startFill=0;endArrow=open;` | **Thoi rỗng ở đầu SOURCE** (whole = source) |
| Composition 1 | `startArrow=diamondThin;startFill=1;endArrow=open;` | **Thoi đặc ở đầu SOURCE** |
| Aggregation 2 | `endArrow=diamondThin;endFill=0;endSize=24;` | **Thoi rỗng ở đầu TARGET** (whole = target) |
| Composition 2 | `endArrow=diamondThin;endFill=1;endSize=24;` | **Thoi đặc ở đầu TARGET** |
| Relation 1 | `endArrow=block;endFill=1;`, nhãn con '1' ở x=−1 | Quan hệ có hướng |
| Inner Class | `startArrow=circlePlus;endArrow=open;` | Lớp lồng |
| Terminate | `startArrow=cross;endArrow=open;` | |
| Message (sequence) | Gọi đồng bộ `endArrow=block;`; trả về `endArrow=open;dashed=1;`; found `startArrow=oval;startFill=1;endArrow=block;`; dạng có `startArrow=circle` | Ký pháp message |
| Activity/state (mẫu đỏ) | `edgeStyle=orthogonalEdgeStyle;endArrow=open;strokeColor=#ff0000;` | Control flow/transition. **Đầu mở**, không phải classic |

### 7.2 Thư viện UML 2.5 (`Sidebar-UML25.js`) [Đã xác minh]

| Mẫu | Style chính |
|---|---|
| Association / Connector (các biến thể) | `endArrow=none;startArrow=none;` · `endArrow=open;` (navigable) · `startArrow=sysMLx;` (đầu không điều hướng) · `startArrow=diamondThin;startFill=0;` (aggregation) · `startArrow=diamondThin;startFill=1;` (composition) |
| Realization | `endArrow=block;endFill=0;dashed=1;` |
| Constraint | `endArrow=none;dashed=1;` |
| Provided Interface | `endArrow=oval;endFill=0;` |
| Required Interface | `endArrow=halfCircle;endFill=0;` |
| Message | `endArrow=open;endFill=0;` (bất đồng bộ) |
| Message, synchronous call | `endArrow=block;endFill=1;` |
| Message, reply | `endArrow=block;endFill=1;dashed=1;` — reply nét đứt đầu đặc, **hợp lệ** theo UML 2.5.1 §17.4.4 |
| Message, create | `endArrow=open;endFill=0;dashed=1;` |

### 7.3 Thư viện ER (`Sidebar-ER.js`) [Đã xác minh]

- Tất cả mẫu dùng `edgeStyle=entityRelationEdgeStyle`, ví dụ:
  - `endArrow=ERmandOne;startArrow=ERmandOne` = "1 to 1";
  - `endArrow=ERzeroToMany;startArrow=ERmandOne` = "1 Mandatory to Many Optional";
  - `endArrow=ERmany;startArrow=ERmany` = "Many to Many".
- **ERD kiểu Chen** không có cạnh riêng: vẽ bằng hình chữ nhật, `rhombus`, đường `endArrow=none`, và nhãn `1`/`M` (thường là `text` tự do).

### 7.4 Thư viện DFD (`Sidebar-DFD.js`) [Đã xác minh]

- Cạnh mẫu "Directional Connector": `endArrow=classic;`.

---

## 8. Bảng giải nghĩa cạnh cho bộ chấm

Bước 1: áp mặc định (mục 2). Bước 2: xét **từng đầu** theo marker. Bước 3: đối chiếu bảng.

| Nghĩa UML / ký pháp | Nét | Đầu có marker | Marker | Fill | Nguồn chuẩn |
|---|---|---|---|---|---|
| Association | liền | không đầu nào, hoặc `open` để chỉ navigability | `none` / `open` | — | OMG §11.5.4 |
| Generalization | liền | đầu lớp **cha** | `block`/`blockThin` | **0** | OMG §9.2.4.2 |
| Realization | **đứt** | đầu **interface** | `block`/`blockThin` | **0** | OMG §7.7.4 |
| Dependency / «include» / «extend» | **đứt** | đầu supplier / use case được include / use case được mở rộng | `open`/`openThin` (cách xử lý `classic` với include/extend ở mục 9) | — | OMG §7.7.4, §18.1.4 |
| Aggregation | liền | đầu **whole** | `diamond`/`diamondThin` | **0** | OMG §11.5.4 |
| Composition | liền | đầu **whole** | `diamond`/`diamondThin` | **1 hoặc thiếu** | OMG §11.5.4 |
| Nối association class | **đứt** | không | `none` | — | OMG §11.5.4 |
| Provided / required interface | liền | đầu interface | `oval` rỗng / `halfCircle` | — | OMG §10.4.4 |
| Message synchronous | liền | đầu nhận | `block`/`classic` | 1 hoặc thiếu | OMG §17.4.4 |
| Message asynchronous | liền | đầu nhận | `open`/`openAsync`/`async` | — | OMG §17.4.4 |
| Reply | **đứt** | đầu nhận | `open` **hoặc** `block` đặc | bất kỳ | OMG §17.4.4 (đầu mở hoặc đặc đều được) |
| Create message | **đứt** | đầu đối tượng mới | `open` | — | OMG §17.4.4 |
| Transition / control flow / luồng DFD / luồng context | liền | đầu đích | `classic`/`open`/`block` | bất kỳ | Chỉ cần có hướng |
| ERD crow's foot | liền | cả hai đầu | `ER…` | — | Wiegers 3e tr.247 |
| ERD Chen | liền | không | `none` + nhãn `1`/`M` | — | Wiegers 3e tr.246–247 |

**Cách tính "đầu có marker":**
- `endArrow ≠ none` → marker ở đầu target.
- `startArrow ≠ none` → marker ở đầu source.
- Có marker **ở cả hai đầu** mà không khớp mẫu hợp lệ (như association hai chiều, ERD) thì đánh dấu review.

---

## 9. Bẫy thường gặp khi chấm

| # | Bẫy | Cách xử lý | Căn cứ |
|---|---|---|---|
| 1 | Sinh viên kéo cạnh ngược, nhưng đặt marker ở `startArrow` | Hướng UML vẫn đúng. **Không** suy hướng từ `source/target` | §6.1; mẫu UML 2.5 đặt thoi ở start |
| 2 | Cạnh không ghi `endArrow` | Thực tế **có mũi tên classic**. Khi đề cần đường không mũi tên (association), đó là sai ký pháp nhẹ | default.xml; bài PE mẫu có 10/29 cạnh như vậy |
| 3 | `endArrow=block` thiếu `endFill=0` | Tam giác **đặc**, nên **không** đạt ký hiệu generalization/realization | `0 != style[endFill]` |
| 4 | include/extend vẽ bằng mũi tên `classic` nét đứt thay cho `open` | Guide xếp trường hợp đúng nhãn, nét và hướng vào REVIEW khi chỉ khác hình dạng đầu mũi tên. Ghi chú để giảng viên xem | OMG §18.1.4; draw.io không có mẫu include/extend |
| 5 | Nhãn «include» có nhiều dạng: `«include»`, `<<include>>`, `&lt;&lt;include&gt;&gt;`, kèm thẻ HTML | Chuẩn hóa trước khi so; giữ nguyên chữ, bỏ thẻ | Quan sát: 103 nhãn «», 10 nhãn << |
| 6 | Multiplicity viết bằng `text` tự do đặt gần cạnh, không phải nhãn con | Không gắn chắc được vào đầu nào; gán theo khoảng cách có thể sai, nên `insufficient_evidence` nếu mục chấm dựa vào nó | Quan sát: nhiều `text` trong tài liệu |
| 7 | Cạnh thiếu `source` hoặc `target` | Không đoán đầu hở thuộc hình nào; `insufficient_evidence` | mxGeometry; Quan sát 30/33 |
| 8 | Vạch `shape=line` (vertex) dùng làm đường nối | Không phải cạnh: không có hai đầu, không có marker | §3 |
| 9 | Mũi tên khối `flexArrow`, `shape=arrow` | Không phải ký pháp UML; review | Format.js |
| 10 | Message nối vào activation bar thay vì lifeline | Khi hình con không có nhãn, tìm qua `parent` đến hình gần nhất có nhãn và ghi `qua hình con` | `DiagramXml.formatEndpoint` |
| 11 | Use case không phải con của khung hệ thống | Khi không có cha là hình, parser dùng các hộp bao đọc trực tiếp từ geometry để tìm hình cấp cao nhất bao trọn use case | `DiagramXml.mapContainers` |
| 12 | Class một ô HTML dài | `<hr>` thành dấu phân cách ngăn. Nhãn dài hơn 1.000 ký tự được cắt và đánh dấu `…(nhãn bị cắt)` | `DiagramXml.clean` |
| 13 | Nhiều trang hoặc nhiều layer; trang nén | Parser đọc các trang có model trong giới hạn cho phép. Bỏ cell và layer có `visible=0` khỏi bản tóm tắt và báo khi có phần tử bị bỏ | `DiagramXml.listGraphModels` và `visibleCells` |
| 14 | Sơ đồ dán dạng ảnh (`shape=image`) | Parser chỉ đọc cell ảnh và thông tin XML sẵn có. Nếu rubric cần nội dung bên trong ảnh, chuyển review | Quan sát: bài PE có 1 hình ảnh |
| 15 | Hình vẽ tay một tam giác hay hình thoi (vertex) đặt sát đầu đường để giả marker | Không phát hiện được bằng style cạnh; review khi đầu cạnh có vertex nhỏ dạng `triangle`/`rhombus` chồng lên | Chưa kiểm |

---

## 10. Số liệu thực tế đã đo

Đo bằng script đọc XML (giải nén trang nén), ngày 2026-11-30.

| Nguồn | File / trang | Cạnh | Thiếu source / target | Nhãn con của cạnh | Tổ hợp marker phổ biến |
|---|---|---|---|---|---|
| Tài liệu của nhóm (`docs/*.drawio`, `uml/**`) | 11 / 35 | 901 | 30 / 33 | 182 | `open` rỗng nét đứt (318); `block` đặc nét liền (317); thiếu `endArrow`, tức classic (59); `open` liền (55); `none` (72) |
| Bộ eval (`ai-eval/grading/*/diagrams`, `grading/*.drawio`) | 20 / 20 | 89 | 0 / 0 | 10 | `none` (38); `open` nét đứt (18); `open` liền (14); `block` (9); `ERmandOne → ERzeroToMany` (6) |
| Một bài PE SWD392 thật của sinh viên (chỉ dùng số tổng hợp) | 1 / 5 | 29 | 3 / 1 | 0 | **thiếu `endArrow` (10)**; `none` (5); `ER…` (8); `block` rỗng nét đứt (2) và nét liền (2); `diamondThin` rỗng ở **end** (1) |

**Rút ra:**
- Sinh viên hay dùng cạnh mặc định (classic).
- Tài liệu "chuẩn" của chính nhóm cũng có cạnh hở.
- Nhãn đầu cạnh phân bố đều hai phía.
- Trong mẫu eval khảo sát ngày 2026-11-30 chưa ghi nhận ca thiếu `endArrow`, cạnh hở hoặc thoi ở `startArrow`. Bộ kiểm thử parser có ca cho cạnh hở và thoi ở `startArrow` (mục 11).

---

## 11. Bản tóm tắt hiện tại của parser

[DiagramXml.compactXml](../backend/src/main/java/edu/aiplatform/assignments/service/DiagramXml.java#L157)
tạo bản tóm tắt văn bản theo từng trang. Phần tóm tắt giữ loại hình, nhãn, thông tin hình chứa, vị trí message theo chiều dọc, kiểu nét và ký hiệu
ở từng đầu cạnh. [DocumentModelService](../backend/src/main/java/edu/aiplatform/assignments/service/DocumentModelService.java#L330)
đưa bản tóm tắt vào block sơ đồ kèm loại sơ đồ nhận diện được. Xem [guide chấm UML](../backend/src/main/resources/grading/uml-grading-guide.md#reading-the-diagram-summary)
để biết cách dùng các dấu hiệu này khi chấm.

| Dữ liệu | Cách parser hiện tại xử lý |
|---|---|
| Trang XML | Đọc `mxGraphModel` trực tiếp hoặc các trang của `mxfile`, giải nén khi cần. Giới hạn XML đầu vào 2 MiB, tối đa 100 trang và ngân sách giải nén dùng chung 10 MiB. |
| Nét và marker | Nhận `dashed=1` hoặc `dashed=true` là nét đứt. Áp `startArrow=none` và `endArrow=classic` khi thiếu giá trị. Với marker hỗ trợ tô, chỉ giá trị fill bằng `0` mới cho đầu rỗng. Marker lạ được giữ dưới dạng `ký hiệu <tên>`. |
| Nhãn cạnh | Nhãn con có geometry tương đối `x ≤ −0,6` hoặc `x ≥ 0,6` được gắn vào đầu nguồn hoặc đích. Các nhãn còn lại ghép với `value` của cạnh bằng dấu gạch đứng và không xuất thành hình riêng. |
| Đầu cạnh | Đầu thiếu ID hiện thành `(không gắn hình)`. Nếu nối vào hình con không có nhãn, parser tìm tổ tiên có nhãn, tối đa 20 cấp, và ghi `qua hình con <id>`. Nếu không tìm được nhãn, giữ ID gốc. Tham chiếu cạnh xuất thành `cạnh [id]`. ID trỏ tới phần tử không đọc được có ghi `(không thấy hình)`. |
| Message và khung sequence | Dùng `exitY`/`entryY` và geometry của hai đầu, hoặc điểm đầu/đích được ghi rõ, để in `y nguồn/đích`. Khung lấy theo parent hoặc khung nhỏ nhất chứa được cả hai đầu của cạnh không có điểm gấp khúc được khai báo. Khi thiếu tọa độ, in `chưa rõ thứ tự dọc`. Thứ tự dòng XML và khoảng cách giữa message không phải bằng chứng về thứ tự thời gian. |
| Vị trí và nhãn rời | Giữ x/y trong bảng hoặc của node con có geometry tương đối để đối chiếu ô, hàng và vị trí port. Bội số ở ô text rời được đánh dấu chưa gắn với đầu cạnh. |
| Hình chứa | Ưu tiên `parent` trong XML. Nếu cha không phải là hình, chọn hình cấp cao nhất có diện tích nhỏ nhất mà vẫn bao trọn hình con. Bỏ suy chứa bằng tọa độ khi có hơn 500 hình cấp cao nhất có geometry. |
| Nhãn HTML | Đổi `<hr>` thành dấu gạch đứng, bỏ các thẻ HTML còn lại và gộp khoảng trắng. Chuẩn hóa stereotype về dạng `<<include>>` hoặc `<<extend>>`. Giữ dấu hiệu in nghiêng/gạch chân từ style và thẻ HTML nhận diện được. Nội dung nhãn vượt 1.000 ký tự được ghi `…(nhãn bị cắt)`. |
| Giới hạn bản tóm tắt | Luồng chấm giới hạn nội dung tóm tắt mỗi block sơ đồ ở 60.000 ký tự và thêm `…(đã cắt)` trước dòng tiếp theo nếu vượt ngưỡng. XML không hợp lệ hoặc không đọc được cho kết quả `(sơ đồ không đọc được)`. |

Các dòng dưới đây là đầu ra được kiểm trong [DocumentModelServiceTest](../backend/src/test/java/edu/aiplatform/assignments/service/DocumentModelServiceTest.java#L425).

```text
- nối "Order" [o] — "Item" [i] (nét liền; đầu "Order" [o]: thoi rỗng, nhãn 1; đầu "Item" [i]: mũi tên mở, nhãn 0..*): contains
- nối ":UI" [ui] — ":Service" [svc] qua hình con bar (nét liền; đầu ":Service" [svc] qua hình con bar: tam giác đặc): book()
- nối ":UI" [ui] — (không gắn hình) (nét đứt; đầu (không gắn hình): mũi tên mở): <<include>>
```

Dấu `—` chỉ thứ tự hai đầu trong XML. Khi chấm, đọc vị trí marker, kiểu nét và nhãn theo từng đầu.
Nhãn text tự do gần cạnh, marker vẽ bằng một hình rời và đầu không gắn hình cần được xem xét khi rubric phụ thuộc
vào bằng chứng đó. Parser hiện xuất văn bản tóm tắt. Khi dùng MCP, `read_grading_context` vẫn trả XML của block và dùng cùng hướng dẫn chấm qua trường `gradingInstructions`.

---

## 12. Nguồn

| Nguồn | Nội dung đã dùng |
|---|---|
| draw.io file format — https://www.drawio.com/docs/reference/file-format/ | `mxfile`/`diagram`/`mxGraphModel`/`root`/`mxCell`; mã hóa trang nén; nhãn cạnh là vertex con có geometry tương đối |
| `jgraph/drawio` @ `44dc33f` (dev, 2026-11-25) — `src/main/webapp/styles/default.xml` | `defaultEdge`: `endArrow=classic` |
| … `src/main/webapp/mxgraph/mxClient.js` (mxClient 32.7.7) | Marker tô đặc khi `0 != style[startFill/endFill]`; danh sách marker đăng ký sẵn |
| … `src/main/webapp/js/grapheditor/Format.js` (khoảng dòng 130–178) | Danh sách marker trong menu và biến thể đặc/rỗng |
| … `src/main/webapp/js/grapheditor/Shapes.js` | Marker bổ sung: `async`, `openAsync`, `box`, `circle`, `circlePlus`, `cross`, `dash`, `halfCircle`… |
| … `src/main/webapp/js/grapheditor/Sidebar.js` (`addUmlPalette`) | Style cạnh/hình của thư viện UML; vị trí nhãn 'parent'/'child'; lifeline là container |
| … `js/diagramly/sidebar/Sidebar-UML25.js`, `Sidebar-ER.js`, `Sidebar-DFD.js` | Style cạnh UML 2.5, ER, DFD |
| `jgraph/mxgraph` (master) — `javascript/src/js/model/mxGeometry.js` | `sourcePoint`/`targetPoint` khi cạnh hở; nhãn cạnh x từ −1 tới 1, y theo pixel, offset |
| … `shape/mxMarker.js`, `shape/mxConnector.js`, `util/mxConstants.js`, `view/mxEdgeStyle.js` | Cách vẽ marker; tên style (`endArrow`, `endFill`, `dashed`, `dashPattern`, `endSize`); các `edgeStyle` |
| OMG UML 2.5.1 (formal/2017-12-05) | Nghĩa của từng ký hiệu (xem [guide chấm UML](../backend/src/main/resources/grading/uml-grading-guide.md)) |
| [DiagramXml.java](../backend/src/main/java/edu/aiplatform/assignments/service/DiagramXml.java) | Hành vi parser tại thời điểm đối chiếu, gồm giải nén, nhận marker ở hai đầu, gom nhãn cạnh và đánh dấu dữ liệu bị cắt |

> **Giới hạn:**
> - Mô tả hình dạng marker ER, `box`, `dash`, `doubleBlock` dựa trên tên trong mã và tên mục thư viện, chưa vẽ thử để đối chiếu.
> - Cạnh nối vào cạnh khác và layer ẩn đã có kiểm thử bản tóm tắt. Chưa kiểm thêm mẫu bài sinh viên cho hai trường hợp này.
> - Số liệu mục 10 chỉ từ 32 file, trong đó chỉ một bài sinh viên.
