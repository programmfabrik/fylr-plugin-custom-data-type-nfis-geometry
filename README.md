> This Plugin / Repo is being maintained by a community of developers.
There is no warranty given or bug fixing guarantee; especially not by
Programmfabrik GmbH. Please use the GitHub issue tracking to report bugs
and self organize bug fixing. Feel free to directly contact the committing
developers.

# NFIS Geometry fylr plugin: Geometry link via WFS-T and Masterportal

This plugin adds the new data type "Geometry link via WFS-T and Masterportal" to a fylr instance. The data type makes it possible to work with geometries via a Geoserver WFS-T and a Masterportal instance.

## Installation

The latest version of this plugin can be found [here](https://github.com/programmfabrik/fylr-plugin-custom-data-type-nfis-geometry/releases/latest/download/CustomDataTypeNFISGeometry.zip).

The ZIP can be downloaded and installed using the plugin manager, or used directly (recommended).

## Configuration

### Base configuration

* *Masterportal URL*: The base URL of the Masterportal instance to be used by the plugin
* *Masterportal version*: The major version (2 or 3) of the Masterportal instance used with the plugin
* *Geoserver account (read only): User name*: The name of the Geoserver account that is used to access the WFS in read-only mode
* *Geoserver account (read only): Password*: The password of the Geoserver account that is used to access the WFS in read-only mode
* *Geoserver account (write permissions): User name*: The name of the Geoserver account that is used to access the WFS for editing data
* *Geoserver account (write permissions): Password*: The password of the Geoserver account that is used to access the WFS for editing data
* *Name of the geometry ID field in the WFS*: The name of the WFS field that is used for storing the geometry UUIDs created by the plugin (default value: "ouuid")
* *Upload geometries*: If enabled, a button for uploading geometries is displayed in the editor
* *Edit geometries*: If enabled, a button for editing geometries is displayed in the editor
* *Delete geometries*: If enabled, a button for deleting geometries is displayed in the editor
* *Replace geometries*: If enabled, a button for replacing geometries is displayed in the editor. A new geometry can be created via upload in Masterportal while the old geometry is deleted.
* *Show search results in Masterportal*: If enabled, a new option in the context menu for selected search results is added that allows opening the geometries of the selected objects in Masterportal
* *Name of WFS field 'Geometry to be deleted'*: This WFS field is set to true if a geometry is about to be replaced with a new one
* *Name of WFS field 'Replaced by'*: For geometries that have been replaced with a new one, the UUID of the new geometry is stored in this WFS field
* *Name of WFS field 'Temporary geometry'*: If the name of a boolean WFS field is entered here, the field is set to true for new geometries that have been created by drawing it via the Masterportal WFS tool
* *ID of tag for marking objects with temporary geometries*: If a tag ID is entered here, the corresponding tag is set on the fylr object after a geometry has been created by drawing it via the Masterportal WFS tool
* *Minimum zoom level*: The minimum zoom level of the plugin map shown in fylr (Default: 2)
* *Maximum zoom level*: The maximum zoom level of the plugin map shown in fylr (Default: 19)
* *Scale line*: If enabled, a scale line is displayed on the plugin map
* *Values*: Allows defining values that can be used in custom JavaScript functions defined in the plugin configuration (see section "Custom JavaScript functions" below).
   * *Name*: Name of the value. The value can be accessed by this name from within a custom JavaScript function.
   * *JavaScript function*: The function to determine the value.
* *Pool names (for value 'poolName')*: The pool name is automatically added to the "values" object. This field can be used to define the level of the pool hierarchy that should be used for determining that pool name. If the pool that the fylr object belongs to is a child of one of these pools, the pool (of the higher hierarchy level) specified here is used. Otherwise, the actual pool is used.
* *Object types*: 
    * *Object type name*: The name of the object type
    * *Geometry fields*: The geometry fields to be configured
        * *Field name (including path)*: The path to the geometry field (e. g. "_nested:object__event.geometry")
        * *SLD file*: The SLD file containing the style definitions to use for displaying geometries on the map
        * *Legend image file*: The image file that is shown in the overlay that can be opened by clicking the legend button in the top right corner of the map
        * *WFS URL for map display*: The base URL of the WFS to be used for displaying data on the map provided by the plugin. It has to be a WFS provided by the configured Geoserver instance. No data is changed via this WFS.
        * *WFS feature type for map display*: The feature type to use when displaying data on the map
        * *WFS URL for editing data*: The base URL of the WFS to be used for editing and deleting geometries. It has to be a WFS-T provided by the configured Geoserver instance.
        * *WFS feature type for editing data*: The feature type to use when editing or deleting geometries via WFS
        * *Add points for displaying icons*: If activated, a point is added to the center of polygons. This point can be styled via the SLD file (e. g. to display a symbol icon at the center of polygons)
        * *Custom style function*: A function body for manipulating OpenLayers styles (see section "Custom styling functions") 
        * *Masterportal: Raster layer ID*: The ID of a raster layer that should be displayed in addition to the vector data in Masterportal. Only displayed when opening Masterportal via the editor.
        * *Masterportal: Vector layer IDs*: The list of possible layer IDs is iterated until an entry is found that matches all conditions.
           * *JavaScript function*: A function body that has to return true for this condition to be matched (see section "Custom JavaScript functions" below).
           * *User group ID*: The ID of a user group that the user must be a member of
           * *Layer ID*: The ID of the layer to show in Masterportal if the two conditions above are matched (or empty)
        * *Data transfer to Geoserver*: If activated, field data is transferred from the fylr object to the Geoserver (via the configured WFS).
        * *Field data to be transferred*: Mappings of a source field (fylr) to a target field (WFS). For each geometry field defined, entered field data is added to the corresponding geometry via a WFS provided by the configured Geoserver instance
           * *Name of WFS target field*: The target field of the WFS to which the data is transferred. If the same target field is used in multiple mapping entries, the values are concatenated with a space character as delimiter.
           * *Name of field in fylr object*: The source field that contains the data to be transferred
           * *JavaScript function for reading the value from the fylr object*: Alternatively to specifying a field name, a custom JavaScript function body for reading the value from the fylr object can be entered (see section "Custom JavaScript functions" below)
        * *Tags to be transferred*: Mappings of a tag ID (fylr) to a target field (WFS). For each geometry field defined, the target field of the corresponding geometry dataset is either set to a defined text value (if the tag is set) or to true/false (depending on whether the tag is set or not) via a WFS provided by the configured Geoserver instance
           * *Name of WFS target field*: The target field of the WFS which should be updated according to the tag
           * *Path to tags in fylr object*: The path to the tags field to be used for reading the tags. If empty, the default "_tags" field is used. This option can be used to refer to tags in linked objects.
           * *Tag ID*: The ID of the tag to check
           * *Value to enter in WFS target field (optional)*: If the tag exists in the object, this value is entered in the WFS target field. If this option is left empty, the value true is entered if the tag exists, otherwise the value false is entered (the WFS target field is expected to be a boolean field then).
        * *WFS target field for pool name* The field of the WFS where the name of the pool that the fylr object belongs to should be stored

* *Linked objects*:

   This option can be used to trigger Geoserver updates in linked objects instead of the object itself.
   * *Object type*: If data is edited in an object of this type, the data in linked objects is transferred to the Geoserver.
   * *Link field name (including path)*: Path to the field used for linking objects
* *Masks to be used when retrieving objects*:

   When retrieving linked objects (e. g. for reading object data to be transferred via WFS, or when triggering Geoserver updates in linked objects), the default mask is used by default. If you want to use another mask depending on the values of the object that contains the object link, you can define a custom JavaScript function here for that purpose.
   * *Object type*: The object type of the linked object to retrieve
   * *JavaScript function for determining mask*: A function body that has to return a mask name (see section "Custom JavaScript functions" below).
* *Masterportal configurations*:

   You can set up options for multiple Masterportal configurations here. These configuration options are then shown in the "Masterportal" section of the user settings. In this way, a Masterportal configuration can be assigned to each user.
   * *Identifier*: Interal identifier for this configuration (for usage by the Fylr plugin only)
   * *Name*: Name of the configuration (as displayed in the selection field in the user settings)
   * *Name of configuration file*: The file name of the configuration file. This file name is included in any Masterportal URL to apply the configuration.

#### Custom JavaScript functions

Custom JavaScript functions can be used in four sections of the plugin configuration:

* For defining values that can be used in other custom JavaScript functions
* For determining which vector layer ID to use for a Masterportal URL
* For transferring object data to the Geoserver
* For defining masks to be used when retrieving linked objects

For custom styling functions (which are also JavaScript functions but work in a different way), see the section "Custom styling functions".

Each JavaScript field expects a function body that has to return a value. The following objects are available from within the function:

* *object*: This includes the object data of the fylr object in question (not the top level data, just the actual field data).
* *values*: This includes all the values that you have set up in the section "Values" of the plugin configuration. In addition, it always includes these default values:
   * uuid: The object UUID
   * objectType: The object type
   * tagIds: An array containing the IDs of all tags that are set for the object
   * poolName: The name of the pool that the object belongs to. Optionally, this can be restricted to the pool name of a higher pool in the hierarchy via the configuration field "Pool names".

When defining values, you already have access to previously defined values via the object "values".

##### Example

Define a value "exampleValue":

if (object.field1 === 'A' && object.field2 === 'B') {
   return 'value1'; 
} else {
   return 'value2';
}

Use the value in a custom function for transferring object data to the Geoserver:

if (values.exampleValue === 'value1') {
   if (object.number !== 200) {
      return 'Number ' + object.number;
   } else {
      return object.description;
   }
} else {
   return 'Some text';
}

#### Custom styling functions

Custom styling functions can be used to manipulate OpenLayers stylings after they have been parsed from the SLD file. The configuration field expects a JavaScript function body. The following objects are available from within the function:

* *styles*: The OpenLayers styles generated from the SLD file. These styles can be manipulated in the function body and have to be returned by the function.
* *feature*: The OpenLayers feature for which the styling function is called. Feature values can be retrieved via "feature.values_".

### Data model configuration

* *Multi selection*: If toggled, multiple geometries can be added to the geometry field. All geometries are shown on a single map. Geometries can be selected on the map to edit or remove them.
