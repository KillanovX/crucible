package com.killanovx.crucible

import android.app.Application
import com.killanovx.crucible.data.CrucibleRepository
import com.killanovx.crucible.service.NotificationHelper

class CrucibleApp : Application() {
    lateinit var repository: CrucibleRepository
        private set

    override fun onCreate() {
        super.onCreate()
        NotificationHelper.ensureChannels(this)
        repository = CrucibleRepository(this)
    }
}
