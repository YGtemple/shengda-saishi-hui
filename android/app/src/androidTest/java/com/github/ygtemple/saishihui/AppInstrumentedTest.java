package com.github.ygtemple.saishihui;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * 仪器化测试：在设备 / 模拟器上运行。包名断言与 applicationId
 * （build.gradle 中 applicationId "com.github.ygtemple.saishihui"）保持一致。
 */
@RunWith(AndroidJUnit4.class)
public class AppInstrumentedTest {

    private static final String APPLICATION_ID = "com.github.ygtemple.saishihui";

    @Test
    public void useAppContext() {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals(APPLICATION_ID, appContext.getPackageName());
    }

    @Test
    public void mainActivityClassIsPresent() throws ClassNotFoundException {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Class<?> activityClass = Class.forName(APPLICATION_ID + ".MainActivity", false, appContext.getClassLoader());
        assertNotNull(activityClass);
    }

    @Test
    public void appLabelIsConfigured() {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        ApplicationInfo info = appContext.getApplicationInfo();
        assertEquals("升达赛事汇", appContext.getString(info.labelRes));
    }
}
