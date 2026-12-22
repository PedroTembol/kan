import type { NextPageWithLayout } from "./_app";
import { getDashboardLayout } from "~/components/Dashboard";
import Personal from "~/views/personal";

const MyTime: NextPageWithLayout = () => <Personal time />;
MyTime.getLayout = (page) => getDashboardLayout(page);
export default MyTime;
