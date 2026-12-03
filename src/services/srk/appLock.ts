import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {makeAutoObservable, runInAction} from 'mobx';

/**
 * SRK Local AI — Private Vault app lock.
 * Uses the Android Keystore through react-native-keychain: reading the
 * secret requires fingerprint / face / device PIN, so unlocking is enforced
 * by the operating system, not just by app code.
 */
const ENABLED_KEY = 'srk.appLock.enabled';
const SERVICE = 'srk.localai.applock';

class AppLockStore {
  enabled = false;
  locked = false;
  ready = false;

  constructor() {
    makeAutoObservable(this);
  }

  async init() {
    const enabled = (await AsyncStorage.getItem(ENABLED_KEY)) === 'true';
    runInAction(() => {
      this.enabled = enabled;
      this.locked = enabled;
      this.ready = true;
    });
  }

  lock() {
    if (this.enabled) {
      this.locked = true;
    }
  }

  async unlock(): Promise<boolean> {
    try {
      const res = await Keychain.getGenericPassword({
        service: SERVICE,
        authenticationPrompt: {
          title: 'Unlock SRK Local AI',
          subtitle: 'Use fingerprint, face or device PIN',
          cancel: 'Cancel',
        },
      });
      if (res) {
        runInAction(() => {
          this.locked = false;
        });
        return true;
      }
    } catch (e) {
      console.warn('SRK unlock failed', e);
    }
    return false;
  }

  /** Turns the lock on (asks for fingerprint/PIN once to confirm). */
  async enable(): Promise<boolean> {
    const level = await Keychain.getSecurityLevel();
    const ok = await Keychain.setGenericPassword('srk', 'vault', {
      service: SERVICE,
      accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      storage: Keychain.STORAGE_TYPE.AES_GCM,
    });
    if (!ok || level === null) {
      return false;
    }
    // Confirm the user can actually unlock before enforcing the lock.
    const confirmed = await this.unlock();
    if (!confirmed) {
      await Keychain.resetGenericPassword({service: SERVICE});
      return false;
    }
    await AsyncStorage.setItem(ENABLED_KEY, 'true');
    runInAction(() => {
      this.enabled = true;
    });
    return true;
  }

  async disable(): Promise<boolean> {
    const confirmed = await this.unlock();
    if (!confirmed) {
      return false;
    }
    await Keychain.resetGenericPassword({service: SERVICE});
    await AsyncStorage.setItem(ENABLED_KEY, 'false');
    runInAction(() => {
      this.enabled = false;
      this.locked = false;
    });
    return true;
  }
}

export const appLockStore = new AppLockStore();
