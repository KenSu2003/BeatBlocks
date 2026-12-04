// Observe USB registry objects. Opening a tty would contend with the flasher.
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static CFMutableDictionaryRef matching_board(CFStringRef serial) {
    int vendor = 0x303a, product = 0x1001;
    CFNumberRef vid = CFNumberCreate(NULL, kCFNumberIntType, &vendor);
    CFNumberRef pid = CFNumberCreate(NULL, kCFNumberIntType, &product);
    CFMutableDictionaryRef props = CFDictionaryCreateMutable(NULL, 0,
        &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CFDictionarySetValue(props, CFSTR("idVendor"), vid);
    CFDictionarySetValue(props, CFSTR("idProduct"), pid);
    if (serial) CFDictionarySetValue(props, CFSTR("USB Serial Number"), serial);
    CFMutableDictionaryRef match = IOServiceMatching("IOUSBHostDevice");
    CFDictionarySetValue(match, CFSTR(kIOPropertyMatchKey), props);
    CFRelease(props);
    CFRelease(vid);
    CFRelease(pid);
    return match;
}

static void list_boards(void) {
    io_iterator_t devices;
    if (IOServiceGetMatchingServices(kIOMainPortDefault, matching_board(NULL), &devices) != KERN_SUCCESS)
        exit(1);
    io_service_t device;
    while ((device = IOIteratorNext(devices))) {
        CFTypeRef serial = IORegistryEntryCreateCFProperty(device, CFSTR("USB Serial Number"), NULL, 0);
        char value[256];
        if (serial && CFGetTypeID(serial) == CFStringGetTypeID() &&
            CFStringGetCString(serial, value, sizeof(value), kCFStringEncodingUTF8))
            puts(value);
        if (serial) CFRelease(serial);
        IOObjectRelease(device);
    }
    IOObjectRelease(devices);
}

static void drain(io_iterator_t iterator) {
    io_service_t device;
    while ((device = IOIteratorNext(iterator))) IOObjectRelease(device);
}

static void publish(void *context, io_iterator_t iterator) {
    drain(iterator); // Rearm notifications before taking the snapshot.
    io_iterator_t matches;
    if (IOServiceGetMatchingServices(kIOMainPortDefault, matching_board(context), &matches) != KERN_SUCCESS)
        exit(1);
    io_service_t device = IOIteratorNext(matches);
    puts(device ? "connected" : "disconnected");
    fflush(stdout);
    if (device) IOObjectRelease(device);
    IOObjectRelease(matches);
}

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    if (!strcmp(argv[1], "--list")) {
        list_boards();
        return 0;
    }
    CFStringRef serial = CFStringCreateWithCString(NULL, argv[1], kCFStringEncodingUTF8);
    IONotificationPortRef notifications = IONotificationPortCreate(kIOMainPortDefault);
    if (!serial || !notifications) return 1;
    CFRunLoopAddSource(CFRunLoopGetCurrent(), IONotificationPortGetRunLoopSource(notifications),
                       kCFRunLoopDefaultMode);
    io_iterator_t attached, detached;
    if (IOServiceAddMatchingNotification(notifications, kIOFirstMatchNotification, matching_board(serial),
            publish, (void *)serial, &attached) != KERN_SUCCESS) return 1;
    drain(attached);
    if (IOServiceAddMatchingNotification(notifications, kIOTerminatedNotification, matching_board(serial),
            publish, (void *)serial, &detached) != KERN_SUCCESS) return 1;
    publish((void *)serial, detached);
    CFRunLoopRun();
    return 1;
}
