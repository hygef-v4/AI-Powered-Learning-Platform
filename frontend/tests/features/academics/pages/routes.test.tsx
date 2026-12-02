import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {afterEach,it,expect,vi} from "vitest";
import {ClassesRoute,ClassDetailRoute} from "@/features/academics/pages/ClassRoutes";
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn()}),useSearchParams:()=>new URLSearchParams(window.location.search)}));
vi.mock("@/shared/auth/useCurrentUser",()=>({useCurrentUser:()=>({displayName:"User"})}));
const session=vi.hoisted(()=>({role:"TEACHER"}));
vi.mock("@/features/identity/hooks/SessionProvider",()=>({useSession:()=>({status:"authenticated",profile:{role:session.role}})}));
afterEach(()=>{vi.unstubAllGlobals();session.role="TEACHER";});
it("loads a teacher's classes by session role without probing the student endpoint",async()=>{
 const fn=vi.fn().mockImplementation(()=>Promise.resolve(Response.json([])));vi.stubGlobal("fetch",fn);
 render(<ClassesRoute/>);expect(await screen.findByRole("heading",{name:"Lớp được phân công"})).toBeInTheDocument();
 expect(fn.mock.calls.map(([url])=>url)).toEqual(["/api/v1/teaching/classes?page=1&size=100"]);
});
it("loads a student's classes from the student endpoint only",async()=>{
 session.role="STUDENT";
 const fn=vi.fn().mockImplementation(()=>Promise.resolve(Response.json([])));vi.stubGlobal("fetch",fn);
 render(<ClassesRoute/>);await waitFor(()=>expect(fn).toHaveBeenCalledTimes(1));
 expect(String(fn.mock.calls[0]?.[0])).toContain("/api/v1/me/classes?");
});
it("reloads a conflicting manager mutation and retains its actionable error",async()=>{
 const course={id:"c",subject:{id:"s",code:"S",name:"Subject"},code:"C",name:"Class",description:"",startsOn:"2027-01-10",term:"SP27",status:"DRAFT",teacher:{id:"t",name:"Teacher",email:"t@test.test"},version:1,activeStudentCount:0,removedStudentCount:0,showGradeDistribution:false,createdAt:"2026-01-01"};
 const fn=vi.fn().mockImplementation((url:string,init:RequestInit)=>Promise.resolve(init.method==="PUT"?Response.json({detail:"Version changed"},{status:409}):url.includes("/students?")?Response.json([]):Response.json(course)));vi.stubGlobal("fetch",fn);
 render(<ClassDetailRoute scope="manager" id="c"/>);fireEvent.click(await screen.findByTestId("class-state-open"));fireEvent.click(screen.getByTestId("class-state-confirm"));
 expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);await waitFor(()=>expect(fn.mock.calls.filter(call=>call[0]==="/api/v1/manager/classes/c").length).toBe(2));
});
it("keeps version conflict visible after reloading a newer info editor",async()=>{
 const course={id:"c",subject:{id:"s",code:"S",name:"Subject"},code:"C",name:"Original",description:"",startsOn:"2027-01-10",term:"SP27",status:"DRAFT",teacher:null,version:1,activeStudentCount:0,removedStudentCount:0,showGradeDistribution:false,createdAt:"2026-01-01"};
 let version=1;
 vi.stubGlobal("fetch",vi.fn().mockImplementation((url:string,init:RequestInit)=>{
  if(init.method==="PATCH"){version=2;return Promise.resolve(Response.json({detail:"Changed"},{status:409}));}
  return Promise.resolve(Response.json(url.includes("/students?")?[]:{...course,version,description:version===1?"Original":"Updated on server"}));
 }));
 render(<ClassDetailRoute scope="manager" id="c"/>);
 fireEvent.change(await screen.findByLabelText(/Mô tả/),{target:{value:"Local edit"}});
 fireEvent.click(screen.getByTestId("class-info-save"));
 await waitFor(()=>expect(screen.getByLabelText(/Mô tả/)).toHaveValue("Updated on server"));
 expect(screen.getByTestId("class-mutation-conflict")).toHaveTextContent("Dữ liệu đã thay đổi");
 fireEvent.change(screen.getByLabelText(/Mô tả/),{target:{value:"Second edit"}});
 fireEvent.click(screen.getByTestId("class-info-save"));
 await waitFor(()=>expect(fetch).toHaveBeenCalledWith("/api/v1/manager/classes/c",expect.objectContaining({method:"PATCH",body:JSON.stringify({name:"Original",description:"Second edit",startsOn:"2027-01-10",version:2})})));
});

it("shows the student class access error with a link back to My Classes", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ code: "CLASS_NOT_FOUND" }, { status: 404 })));
  render(<ClassDetailRoute scope="me" id="missing" />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy lớp hoặc bạn không có quyền truy cập.");
  expect(screen.getByRole("link", { name: "Về lớp của tôi" })).toHaveAttribute("href", "/classes");
  expect(screen.queryByRole("button", { name: "Tải lại trang" })).not.toBeInTheDocument();
});
