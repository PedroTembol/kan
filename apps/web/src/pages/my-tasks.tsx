import type { NextPageWithLayout } from "./_app";
import { getDashboardLayout } from "~/components/Dashboard";
import Personal from "~/views/personal";

const MyTasks: NextPageWithLayout = () => <Personal />;
MyTasks.getLayout = (page) => getDashboardLayout(page);
export default MyTasks;
