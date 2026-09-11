import type { NextPageWithLayout } from "~/pages/_app";
import { getDashboardLayout } from "~/components/Dashboard";
import { SettingsLayout } from "~/components/SettingsLayout";
import TimeSettings from "~/views/settings/TimeSettings";
import Popup from "~/components/Popup";

const TimeSettingsPage: NextPageWithLayout = () => {
  return (
    <SettingsLayout currentTab="time">
      <TimeSettings />
      <Popup />
    </SettingsLayout>
  );
};

TimeSettingsPage.getLayout = (page) => getDashboardLayout(page);

export default TimeSettingsPage;
